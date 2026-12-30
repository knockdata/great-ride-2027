// native/steering_wheel/steering_wheel.h: a steering wheel with pedals, a Logitech G29 or G27 on USB. The first one found is taken, one
// plugged in later too.
#pragma once
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

// The page asks once a picture (game/controls/steering_wheel_window.js), on the window's own thread. spring: how hard the wheel is drawn back to
// its middle, 0 (it turns freely) to 1; push: the wheel pushed to a side until it is told otherwise, -1 to 1. Written into answer, as
// JSON: { product, turned, gas, brake, clutch, hat, pressed }, or null while no wheel has said anything. product: 29 or 27; 4 for a G29
// whose switch stands on PS4, where it says nothing we read (every other number is 0 then); turned: the wheel from its middle,
// degrees, + to the right, 450 at most; the pedals 0 let go to 1 pressed down; hat: the arrow buttons as a clock's eighths, 0 up, 2
// right, 4 down, 6 left, 8 none; pressed: the buttons that are down, bit 0 the wheel's first button
void steering_wheel_ask(double spring, double push, char *answer, size_t length);

#ifdef __cplusplus
}
#endif
