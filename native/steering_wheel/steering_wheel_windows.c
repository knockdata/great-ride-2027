// native/steering_wheel/steering_wheel_windows.c — the wheel on Windows, read through DirectInput, with Logitech's driver (G HUB, or the older
// Logitech Gaming Software) or without it. The driver tells a plain wheel to be a G27 or a G29 and makes the forces. Without it (as
// on Windows for ARM) the wheel gets the commands from here, as on the Mac; a G29 takes no forces this way, as Windows sends it only
// reports longer than it reads.
#ifdef _WIN32
#define COBJMACROS
#define DIRECTINPUT_VERSION 0x0800
#include <windows.h>
#include <dinput.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>
#include "steering_wheel_shared.h"

#define BUTTONS 32
#define MIDDLE 32768

// what the wheel is asked for; every part of it may be missing
typedef struct {
	LONG x;
	LONG y;
	LONG z;
	LONG turned_z;
	LONG slider;
	DWORD hat;
	BYTE buttons[BUTTONS];
} Asked;

static IDirectInput8W* input;
static IDirectInputDevice8W* device;
static IDirectInputEffect* spring;
static IDirectInputEffect* push;
static int product;
static Asked first;
static int heard;
// Logitech's driver has the gas on Y and the clutch on a slider; without it they are where the wheel itself has them, Z and Y
static int has_slider;
// how many devices Windows had when a wheel was last looked for
static UINT devices_seen = (UINT)-1;
// the wheel's own USB pipe, for commands where no driver makes the forces
static HANDLE wheel_pipe = INVALID_HANDLE_VALUE;

// count commands of seven bytes, one after the other; Windows wants the report's number, 0, before each
static int tell_wheel(HANDLE wheel, const uint8_t* commands, int count) {
	int told = 0;
	for (int index = 0; index < count; index += 1) {
		uint8_t numbered[8] = { 0 };
		DWORD written = 0;
		memcpy(numbered + 1, commands + index * 7, 7);
		told += WriteFile(wheel, numbered, sizeof numbered, &written, NULL) != 0;
	}
	return told == count;
}

// the pipe of the first Logitech device with this product number; version: its version number
static HANDLE open_pipe(int wanted, int* version) {
	static RAWINPUTDEVICELIST devices[256];
	UINT most = 256;
	UINT count = GetRawInputDeviceList(devices, &most, sizeof(RAWINPUTDEVICELIST));
	HANDLE found = INVALID_HANDLE_VALUE;
	for (UINT index = 0; count != (UINT)-1 && index < count; index += 1) {
		RID_DEVICE_INFO about = { .cbSize = sizeof about };
		UINT about_size = sizeof about;
		WCHAR name[512] = { 0 };
		UINT name_length = 511;
		int is_wheel = devices[index].dwType == RIM_TYPEHID && GetRawInputDeviceInfoW(devices[index].hDevice, RIDI_DEVICEINFO, &about, &about_size) != (UINT)-1
			&& about.hid.dwVendorId == LOGITECH && (int)about.hid.dwProductId == wanted;
		if (is_wheel && found == INVALID_HANDLE_VALUE && GetRawInputDeviceInfoW(devices[index].hDevice, RIDI_DEVICENAME, name, &name_length) != (UINT)-1) {
			*version = (int)about.hid.dwVersionNumber;
			found = CreateFileW(name, GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
		}
	}
	return found;
}

// a plain wheel told to be itself: it leaves the bus and comes back as a G29 or a G27
static void wake_plain_wheel(void) {
	int version = 0;
	HANDLE plain = open_pipe(PLAIN_WHEEL, &version);
	if (plain != INVALID_HANDLE_VALUE) {
		int told = 0;
		if (steering_wheel_behind(version) != 0) {
			uint8_t commands[14];
			steering_wheel_be(commands, steering_wheel_behind(version));
			told = tell_wheel(plain, commands, 2);
		}
		printf("great ride: a plain steering wheel, version %04x, %s\n", version, told ? "told to be itself" : "stays one");
		CloseHandle(plain);
	}
}

static BOOL CALLBACK slider_found(const DIDEVICEOBJECTINSTANCEW* object, void* context) {
	has_slider = has_slider || IsEqualGUID(&object->guidType, &GUID_Slider);
	return DIENUM_CONTINUE;
}

static void set_number(REFGUID property, DWORD value) {
	DIPROPDWORD number = { .diph = { sizeof(DIPROPDWORD), sizeof(DIPROPHEADER), 0, DIPH_DEVICE }, .dwData = value };
	IDirectInputDevice8_SetProperty(device, property, &number.diph);
}

// what a wheel is read as: every axis from 0 to 65535
static HRESULT ask_for(void) {
	static DIOBJECTDATAFORMAT objects[6 + BUTTONS];
	const GUID* kinds[5] = { &GUID_XAxis, &GUID_YAxis, &GUID_ZAxis, &GUID_RzAxis, &GUID_Slider };
	for (int index = 0; index < 5; index += 1) {
		objects[index] = (DIOBJECTDATAFORMAT){ kinds[index], (DWORD)index * sizeof(LONG), DIDFT_OPTIONAL | DIDFT_AXIS | DIDFT_ANYINSTANCE, 0 };
	}
	objects[5] = (DIOBJECTDATAFORMAT){ &GUID_POV, offsetof(Asked, hat), DIDFT_OPTIONAL | DIDFT_POV | DIDFT_ANYINSTANCE, 0 };
	for (int index = 0; index < BUTTONS; index += 1) {
		objects[6 + index] = (DIOBJECTDATAFORMAT){ NULL, (DWORD)(offsetof(Asked, buttons) + (size_t)index), DIDFT_OPTIONAL | DIDFT_BUTTON | DIDFT_ANYINSTANCE, 0 };
	}
	DIDATAFORMAT format = { sizeof(DIDATAFORMAT), sizeof(DIOBJECTDATAFORMAT), DIDF_ABSAXIS, sizeof(Asked), 6 + BUTTONS, objects };
	HRESULT asked = IDirectInputDevice8_SetDataFormat(device, &format);
	DIPROPRANGE range = { .diph = { sizeof(DIPROPRANGE), sizeof(DIPROPHEADER), 0, DIPH_DEVICE }, .lMin = 0, .lMax = 65535 };
	IDirectInputDevice8_SetProperty(device, DIPROP_RANGE, &range.diph);
	set_number(DIPROP_DEADZONE, 0);
	return asked;
}

static BOOL CALLBACK own_window(HWND window, LPARAM found) {
	*(HWND*)found = IsWindowVisible(window) ? window : *(HWND*)found;
	return *(HWND*)found == NULL;
}

// an effect on the wheel's own axis that goes on until it is changed
static IDirectInputEffect* make_effect(REFGUID kind, void* parameters, DWORD length) {
	static DWORD axis = offsetof(Asked, x);
	static LONG direction = 1;
	DIEFFECT effect = { .dwSize = sizeof(DIEFFECT), .dwFlags = DIEFF_CARTESIAN | DIEFF_OBJECTOFFSETS, .dwDuration = INFINITE, .dwGain = DI_FFNOMINALMAX,
		.dwTriggerButton = DIEB_NOTRIGGER, .cAxes = 1, .rgdwAxes = &axis, .rglDirection = &direction, .cbTypeSpecificParams = length, .lpvTypeSpecificParams = parameters };
	IDirectInputEffect* made = NULL;
	if (FAILED(IDirectInputDevice8_CreateEffect(device, kind, &effect, &made, NULL))) {
		made = NULL;
	}
	return made;
}

static void make_forces(int number) {
	DICONDITION centre = { 0 };
	DICONSTANTFORCE none = { 0 };
	set_number(DIPROP_AUTOCENTER, DIPROPAUTOCENTER_OFF);
	spring = make_effect(&GUID_Spring, &centre, sizeof centre);
	push = make_effect(&GUID_ConstantForce, &none, sizeof none);
	if (spring == NULL) {
		int version = 0;
		uint8_t command[7];
		steering_wheel_range(command, (int)(2 * WHEEL_DEGREES));
		wheel_pipe = open_pipe(number, &version);
		if (wheel_pipe != INVALID_HANDLE_VALUE && tell_wheel(wheel_pipe, command, 1) == 0) {
			CloseHandle(wheel_pipe);
			wheel_pipe = INVALID_HANDLE_VALUE;
		}
	}
	printf("great ride: the steering wheel takes %s\n", spring != NULL ? "forces from its driver" : (wheel_pipe != INVALID_HANDLE_VALUE ? "forces from the game" : "no forces: they need Logitech's driver"));
}

static BOOL CALLBACK wheel_found(const DIDEVICEINSTANCEW* instance, void* context) {
	int vendor = LOWORD(instance->guidProduct.Data1);
	int found = HIWORD(instance->guidProduct.Data1);
	int known = vendor == LOGITECH ? steering_wheel_product(found) : 0;
	if (known == 4) {
		steering_wheel_now = (SteeringWheel){ .product = 4, .hat = 8 };
	} else if (known != 0 && SUCCEEDED(IDirectInput8_CreateDevice(input, &instance->guidInstance, &device, NULL))) {
		HWND window = NULL;
		product = known;
		heard = 0;
		has_slider = 0;
		memset(&first, 0, sizeof first);
		EnumThreadWindows(GetCurrentThreadId(), own_window, (LPARAM)&window);
		IDirectInputDevice8_EnumObjects(device, slider_found, NULL, DIDFT_AXIS);
		HRESULT asked = ask_for();
		// the forces want the wheel for this game alone
		if (window == NULL || FAILED(IDirectInputDevice8_SetCooperativeLevel(device, window, DISCL_EXCLUSIVE | DISCL_BACKGROUND))) {
			IDirectInputDevice8_SetCooperativeLevel(device, window, DISCL_NONEXCLUSIVE | DISCL_BACKGROUND);
		}
		printf("great ride: a steering wheel: product %04x, %s driver, asked %08lx\n", found, has_slider ? "Logitech's" : "Windows's own", (unsigned long)asked);
		make_forces(found);
		IDirectInputDevice8_Acquire(device);
		steering_wheel_now = (SteeringWheel){ 0 };
	}
	return device == NULL ? DIENUM_CONTINUE : DIENUM_STOP;
}

static void let_go(void) {
	if (spring != NULL) {
		IDirectInputEffect_Release(spring);
	}
	if (push != NULL) {
		IDirectInputEffect_Release(push);
	}
	if (wheel_pipe != INVALID_HANDLE_VALUE) {
		CloseHandle(wheel_pipe);
		wheel_pipe = INVALID_HANDLE_VALUE;
	}
	IDirectInputDevice8_Unacquire(device);
	IDirectInputDevice8_Release(device);
	spring = NULL;
	push = NULL;
	device = NULL;
	steering_wheel_now = (SteeringWheel){ 0 };
	devices_seen = (UINT)-1;
}

// dinput8.dll is opened at run time: a program that never asks for a wheel does not need it
static void open_input(void) {
	typedef HRESULT(WINAPI * Create)(HINSTANCE, DWORD, REFIID, void**, IUnknown*);
	static int opened;
	if (opened == 0) {
		opened = 1;
		HMODULE library = LoadLibraryW(L"dinput8.dll");
		Create create = library != NULL ? (Create)(void*)GetProcAddress(library, "DirectInput8Create") : NULL;
		if (create == NULL || FAILED(create(GetModuleHandleW(NULL), DIRECTINPUT_VERSION, &IID_IDirectInput8W, (void**)&input, NULL))) {
			input = NULL;
			printf("great ride: no steering wheel can be read: dinput8.dll does not open\n");
		}
	}
}

// looked for only when Windows has more or fewer devices than the last time: asking for the wheels takes many milliseconds
static void look(void) {
	UINT count = 0;
	GetRawInputDeviceList(NULL, &count, sizeof(RAWINPUTDEVICELIST));
	if (input != NULL && count != devices_seen) {
		devices_seen = count;
		steering_wheel_now = (SteeringWheel){ 0 };
		IDirectInput8_EnumDevices(input, DI8DEVCLASS_GAMECTRL, wheel_found, NULL, DIEDFL_ATTACHEDONLY);
		if (device == NULL) {
			wake_plain_wheel();
		}
	}
}

static double pedal(LONG value) {
	return (65535 - value) / 65535.0;
}

static void read_wheel(const Asked* asked) {
	SteeringWheel wheel = {
		.product = product,
		.turned = (double)(asked->x - MIDDLE) / MIDDLE * WHEEL_DEGREES,
		.gas = pedal(has_slider ? asked->y : asked->z),
		.brake = pedal(asked->turned_z),
		.clutch = pedal(has_slider ? asked->slider : asked->y),
		// a hundredth of a degree clockwise from the top; 65535 in its lower half: none
		.hat = LOWORD(asked->hat) == 0xffff ? 8 : (int)(asked->hat / 4500) % 8,
	};
	for (int index = 0; index < BUTTONS; index += 1) {
		wheel.pressed |= (asked->buttons[index] & 0x80) != 0 ? 1u << index : 0;
	}
	steering_wheel_now = wheel;
}

void steering_wheel_poll(void) {
	open_input();
	if (device == NULL) {
		look();
	} else {
		Asked asked;
		IDirectInputDevice8_Poll(device);
		HRESULT answered = IDirectInputDevice8_GetDeviceState(device, sizeof asked, &asked);
		if (answered == DIERR_INPUTLOST || answered == DIERR_NOTACQUIRED) {
			// lost for a moment, or pulled out
			if (IDirectInputDevice8_Acquire(device) == (HRESULT)DIERR_UNPLUGGED) {
				let_go();
			}
		} else if (answered == (HRESULT)DIERR_UNPLUGGED) {
			let_go();
		} else if (SUCCEEDED(answered)) {
			// a wheel counts from its first change on: before its first word every axis stands in the middle, the pedals half pressed
			if (first.x == 0 && first.z == 0 && first.y == 0) {
				first = asked;
			}
			heard = heard || memcmp(&first, &asked, sizeof asked) != 0;
			if (heard) {
				read_wheel(&asked);
			}
		}
	}
}

static void change(IDirectInputEffect* effect, void* parameters, DWORD length) {
	if (effect != NULL) {
		DIEFFECT changed = { .dwSize = sizeof(DIEFFECT), .cbTypeSpecificParams = length, .lpvTypeSpecificParams = parameters };
		IDirectInputEffect_SetParameters(effect, &changed, DIEP_TYPESPECIFICPARAMS | DIEP_START);
	}
}

void steering_wheel_tell_spring(double strength) {
	LONG force = (LONG)(strength * DI_FFNOMINALMAX);
	DICONDITION centre = { .lOffset = 0, .lPositiveCoefficient = force, .lNegativeCoefficient = force, .dwPositiveSaturation = (DWORD)force, .dwNegativeSaturation = (DWORD)force, .lDeadBand = 0 };
	change(spring, &centre, sizeof centre);
	if (wheel_pipe != INVALID_HANDLE_VALUE) {
		uint8_t commands[14];
		steering_wheel_centre(commands, strength);
		tell_wheel(wheel_pipe, commands, 2);
	}
}

void steering_wheel_tell_push(double force) {
	DICONSTANTFORCE constant = { (LONG)(force * DI_FFNOMINALMAX) };
	change(push, &constant, sizeof constant);
	if (wheel_pipe != INVALID_HANDLE_VALUE) {
		uint8_t command[7];
		steering_wheel_force(command, force);
		tell_wheel(wheel_pipe, command, 1);
	}
}

#endif
