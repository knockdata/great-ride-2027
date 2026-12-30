// native/steering_wheel/steering_wheel_shared.h — steering_wheel.c, which both systems share, and the part each has of its own:
// steering_wheel_mac.c, steering_wheel_windows.c.
#pragma once
#include "steering_wheel_report.h"

// what the wheel said last; a system's own part writes it
extern SteeringWheel steering_wheel_now;
// looks for a wheel and reads what it said meanwhile: called once a picture, so it never waits
void steering_wheel_poll(void);
// the wheel told a new spring or push
void steering_wheel_tell_spring(double strength);
void steering_wheel_tell_push(double force);
