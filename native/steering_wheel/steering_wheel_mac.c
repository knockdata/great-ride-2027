// native/steering_wheel/steering_wheel_mac.c — the wheel on the Mac, through IOKit's human interface devices: no program or driver of
// Logitech's is needed. A wheel says "I am an old plain wheel" when it is plugged in; it is told to be itself, leaves the bus and
// comes back as a G29 or G27. What it says comes through the main run loop; what it is told goes out on a queue of its own, as each
// command waits for the USB.
#ifdef __APPLE__
#include <TargetConditionals.h>
#if !TARGET_OS_IPHONE
#include <IOKit/hid/IOHIDManager.h>
#include <dispatch/dispatch.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "steering_wheel_shared.h"

#define REPORT_MOST 64

static IOHIDManagerRef manager;
static dispatch_queue_t orders;
// the wheel that is read, its USB product number and where its reports are put
static IOHIDDeviceRef device;
static int device_product;
static uint8_t report[REPORT_MOST];

static int number_of(IOHIDDeviceRef wheel, CFStringRef key) {
	int number = 0;
	CFTypeRef value = IOHIDDeviceGetProperty(wheel, key);
	if (value != NULL && CFGetTypeID(value) == CFNumberGetTypeID()) {
		CFNumberGetValue(value, kCFNumberIntType, &number);
	}
	return number;
}

// count commands of seven bytes, one after the other
static void tell(IOHIDDeviceRef wheel, const uint8_t* commands, int count) {
	uint8_t* copy = malloc((size_t)count * 7);
	memcpy(copy, commands, (size_t)count * 7);
	CFRetain(wheel);
	dispatch_async(orders, ^{
		for (int index = 0; index < count; index += 1) {
			IOReturn said = IOHIDDeviceSetReport(wheel, kIOHIDReportTypeOutput, 0, copy + index * 7, 7);
			if (said != kIOReturnSuccess) {
				printf("great ride: the steering wheel took no command (0x%08x)\n", said);
			}
		}
		free(copy);
		CFRelease(wheel);
	});
}

static void heard(void* context, IOReturn result, void* sender, IOHIDReportType type, uint32_t identifier, uint8_t* bytes, CFIndex length) {
	if (result == kIOReturnSuccess && length > 0) {
		steering_wheel_read(&steering_wheel_now, device_product, bytes, (size_t)length);
	}
}

static void plugged_in(void* context, IOReturn result, void* sender, IOHIDDeviceRef wheel) {
	int product = number_of(wheel, CFSTR(kIOHIDProductIDKey));
	int version = number_of(wheel, CFSTR(kIOHIDVersionNumberKey));
	printf("great ride: a steering wheel: product %04x, version %04x\n", product, version);
	if (product == PLAIN_WHEEL && steering_wheel_behind(version) != 0) {
		uint8_t commands[14];
		steering_wheel_be(commands, steering_wheel_behind(version));
		tell(wheel, commands, 2);
	} else if (product == G29_ON_PS4 && device == NULL) {
		steering_wheel_now = (SteeringWheel){ .product = 4, .hat = 8 };
	} else if ((product == G29_WHEEL || product == G27_WHEEL) && device == NULL) {
		device = wheel;
		device_product = product;
		steering_wheel_now = (SteeringWheel){ 0 };
		uint8_t command[7];
		steering_wheel_range(command, (int)(2 * WHEEL_DEGREES));
		tell(wheel, command, 1);
		IOHIDDeviceRegisterInputReportCallback(wheel, report, REPORT_MOST, heard, NULL);
	}
}

static void pulled_out(void* context, IOReturn result, void* sender, IOHIDDeviceRef wheel) {
	if (wheel == device) {
		device = NULL;
		steering_wheel_now = (SteeringWheel){ 0 };
	} else if (device == NULL && number_of(wheel, CFSTR(kIOHIDProductIDKey)) == G29_ON_PS4) {
		steering_wheel_now = (SteeringWheel){ 0 };
	}
}

// the Logitech wheels alone: no keyboard or mouse is asked for, so macOS asks the player for no permission
static CFArrayRef wanted_wheels(void) {
	static const int PRODUCTS[4] = { G29_WHEEL, G27_WHEEL, G29_ON_PS4, PLAIN_WHEEL };
	CFMutableArrayRef wanted = CFArrayCreateMutable(NULL, 0, &kCFTypeArrayCallBacks);
	for (int index = 0; index < 4; index += 1) {
		int vendor = LOGITECH;
		CFNumberRef vendor_number = CFNumberCreate(NULL, kCFNumberIntType, &vendor);
		CFNumberRef product_number = CFNumberCreate(NULL, kCFNumberIntType, &PRODUCTS[index]);
		const void* keys[2] = { CFSTR(kIOHIDVendorIDKey), CFSTR(kIOHIDProductIDKey) };
		const void* values[2] = { vendor_number, product_number };
		CFDictionaryRef one = CFDictionaryCreate(NULL, keys, values, 2, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
		CFArrayAppendValue(wanted, one);
		CFRelease(one);
		CFRelease(vendor_number);
		CFRelease(product_number);
	}
	return wanted;
}

// once, the first time a wheel is asked for
void steering_wheel_poll(void) {
	if (manager == NULL) {
		orders = dispatch_queue_create("steering wheel", DISPATCH_QUEUE_SERIAL);
		manager = IOHIDManagerCreate(NULL, kIOHIDOptionsTypeNone);
		CFArrayRef wanted = wanted_wheels();
		IOHIDManagerSetDeviceMatchingMultiple(manager, wanted);
		CFRelease(wanted);
		IOHIDManagerRegisterDeviceMatchingCallback(manager, plugged_in, NULL);
		IOHIDManagerRegisterDeviceRemovalCallback(manager, pulled_out, NULL);
		IOHIDManagerScheduleWithRunLoop(manager, CFRunLoopGetMain(), kCFRunLoopCommonModes);
		IOReturn opened = IOHIDManagerOpen(manager, kIOHIDOptionsTypeNone);
		if (opened != kIOReturnSuccess) {
			printf("great ride: no steering wheel can be read (0x%08x)\n", opened);
		}
	}
}

void steering_wheel_tell_spring(double strength) {
	if (device != NULL) {
		uint8_t commands[14];
		steering_wheel_centre(commands, strength);
		tell(device, commands, 2);
	}
}

void steering_wheel_tell_push(double force) {
	if (device != NULL) {
		uint8_t command[7];
		steering_wheel_force(command, force);
		tell(device, command, 1);
	}
}

#endif
#endif
