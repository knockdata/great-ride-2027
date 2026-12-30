// native/steering_wheel/steering_wheel_report.c — steering_wheel_report.h. The bytes are as the Linux kernel's driver (drivers/hid/hid-lg4ff.c)
// and SDL's (src/joystick/hidapi/SDL_hidapi_lg4ff.c) have them.
#include "steering_wheel_report.h"
#include <string.h>

double steering_wheel_share(double value) {
	return value > 0 ? (value < 1 ? value : 1) : 0;
}

double steering_wheel_side(double value) {
	return value > -1 ? (value < 1 ? value : 1) : -1;
}

int steering_wheel_product(int product) {
	int known = product == G29_WHEEL ? 29 : 0;
	known = product == G27_WHEEL ? 27 : known;
	return product == G29_ON_PS4 ? 4 : known;
}

int steering_wheel_behind(int version) {
	int product = (version & 0xfff0) == 0x1230 ? G27_WHEEL : 0;
	return (version & 0xfff8) == 0x1350 || (version & 0xff00) == 0x8900 ? G29_WHEEL : product;
}

// a pedal's byte: 255 let go, 0 pressed down
static double pedal(uint8_t byte) {
	return (255 - byte) / 255.0;
}

int steering_wheel_read(SteeringWheel* wheel, int product, const uint8_t* bytes, size_t length) {
	int whole = 0;
	if (product == G29_WHEEL && length >= 12) {
		// the arrows, 25 buttons, 3 bits of nothing, then the wheel in 16 bits and a byte for each pedal
		whole = 1;
		wheel->pressed = ((uint32_t)bytes[0] >> 4 | (uint32_t)bytes[1] << 4 | (uint32_t)bytes[2] << 12 | (uint32_t)bytes[3] << 20) & 0x1ffffff;
		wheel->turned = ((bytes[4] | bytes[5] << 8) - 32768) / 32768.0 * WHEEL_DEGREES;
		wheel->gas = pedal(bytes[6]);
		wheel->brake = pedal(bytes[7]);
		wheel->clutch = pedal(bytes[8]);
	} else if (product == G27_WHEEL && length >= 11) {
		// the arrows, 22 buttons, the wheel in 14 bits, a byte for each pedal, two for the gear stick's place; its reverse gear, the 23rd
		// button, stands apart in the last byte
		whole = 1;
		wheel->pressed = (((uint32_t)bytes[0] >> 4 | (uint32_t)bytes[1] << 4 | (uint32_t)bytes[2] << 12 | (uint32_t)bytes[3] << 20) & 0x3fffff) | (uint32_t)(bytes[10] & 1) << 22;
		wheel->turned = ((bytes[3] >> 2 | bytes[4] << 6) - 8192) / 8192.0 * WHEEL_DEGREES;
		wheel->gas = pedal(bytes[5]);
		wheel->brake = pedal(bytes[6]);
		wheel->clutch = pedal(bytes[7]);
	}
	if (whole) {
		wheel->product = steering_wheel_product(product);
		wheel->hat = (bytes[0] & 0x0f) < 8 ? bytes[0] & 0x0f : 8;
	}
	return whole;
}

void steering_wheel_be(uint8_t* command, int product) {
	static const uint8_t G29[14] = { 0xf8, 0x0a, 0, 0, 0, 0, 0, 0xf8, 0x09, 0x05, 0x01, 0x01, 0, 0 };
	static const uint8_t G27[14] = { 0xf8, 0x0a, 0, 0, 0, 0, 0, 0xf8, 0x09, 0x04, 0x01, 0x00, 0, 0 };
	memcpy(command, product == G29_WHEEL ? G29 : G27, 14);
}

void steering_wheel_range(uint8_t* command, int degrees) {
	const uint8_t range[7] = { 0xf8, 0x81, (uint8_t)(degrees & 0xff), (uint8_t)(degrees >> 8), 0, 0, 0 };
	memcpy(command, range, 7);
}

void steering_wheel_centre(uint8_t* command, double strength) {
	memset(command, 0, 14);
	double wanted = steering_wheel_share(strength);
	if (wanted > 0) {
		// how steeply the force grows from the middle, and how large it gets at most: slower above two thirds and faster
		double steep = wanted < 2.0 / 3 ? wanted * 9 : 6 + (wanted - 2.0 / 3) * 4.5;
		double most = wanted < 2.0 / 3 ? wanted * 192 : 128 + (wanted - 2.0 / 3) * 381;
		command[0] = 0xfe;
		command[1] = 0x0d;
		command[2] = (uint8_t)steep;
		command[3] = (uint8_t)steep;
		command[4] = (uint8_t)most;
		command[7] = 0x14;
	} else {
		// the spring off, said twice
		command[0] = 0xf5;
		command[7] = 0xf5;
	}
}

void steering_wheel_force(uint8_t* command, double force) {
	memset(command, 0, 7);
	int level = 0x80 + (int)(steering_wheel_side(force) * 127);
	command[0] = level == 0x80 ? 0x13 : 0x11;
	if (level != 0x80) {
		command[1] = 0x08;
		command[2] = (uint8_t)level;
		command[3] = 0x80;
	} else {
		// no force: the slot is let go
	}
}
