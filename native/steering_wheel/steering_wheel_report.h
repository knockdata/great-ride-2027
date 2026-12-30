// native/steering_wheel/steering_wheel_report.h — what a Logitech G29 or G27 says over USB, and what it is told, the same on every system.
#pragma once
#include <stddef.h>
#include <stdint.h>

#define LOGITECH 0x046d
#define G29_WHEEL 0xc24f
#define G27_WHEEL 0xc29b
// a G29 whose switch stands on PS4
#define G29_ON_PS4 0xc260
// how either says what it is until it is told to be itself: an old wheel of 200 degrees
#define PLAIN_WHEEL 0xc294
// from its middle to one end
#define WHEEL_DEGREES 450.0

typedef struct {
	// 29, 27 or 4 (steering_wheel.h); 0: none, or nothing said yet
	int product;
	double turned;
	double gas;
	double brake;
	double clutch;
	int hat;
	uint32_t pressed;
} SteeringWheel;

// 29, 27 or 4 for a USB product number, 0 for any other
int steering_wheel_product(int product);
// a report's bytes read into wheel; 1 when they were a whole report of that product
int steering_wheel_read(SteeringWheel* wheel, int product, const uint8_t* bytes, size_t length);
// which of the two a plain wheel is by its version number: G29_WHEEL, G27_WHEEL or 0
int steering_wheel_behind(int version);
// The commands, seven bytes each: be a G29 or a G27 (two commands, 14 bytes); turn so many degrees from end to end; a spring to the
// middle, 0 to 1 (two commands, 14 bytes); a push to a side, -1 to 1
void steering_wheel_be(uint8_t* command, int product);
void steering_wheel_range(uint8_t* command, int degrees);
void steering_wheel_centre(uint8_t* command, double strength);
void steering_wheel_force(uint8_t* command, double force);
// 0 to 1, and -1 to 1
double steering_wheel_share(double value);
double steering_wheel_side(double value);
