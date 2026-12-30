// native/steering_wheel/steering_wheel.c: steering_wheel.h on both systems: what the system's own part read is handed over, and the wheel is
// told a force only when it changes.
#include "steering_wheel.h"
#include "steering_wheel_shared.h"
#include <stdio.h>

// a spring in so many steps: a finer change is not felt
#define SPRING_STEPS 16

SteeringWheel steering_wheel_now;
static int spring_told = -1;
static double push_told;
static int told_product;

static void tell(double spring, double push) {
	int step = (int)(steering_wheel_share(spring) * SPRING_STEPS + 0.5);
	double side = steering_wheel_side(push);
	if (step != spring_told) {
		spring_told = step;
		steering_wheel_tell_spring((double)step / SPRING_STEPS);
	}
	if (side != push_told) {
		push_told = side;
		steering_wheel_tell_push(side);
	}
}

void steering_wheel_ask(double spring, double push, char *answer, size_t length) {
	steering_wheel_poll();
	const SteeringWheel *now = &steering_wheel_now;
	if (now->product != told_product) {
		// another wheel, or none: it knows nothing of the forces
		told_product = now->product;
		spring_told = -1;
		push_told = 0;
	}
	if (now->product != 0) {
		tell(spring, push);
		snprintf(answer, length, "{\"product\":%d,\"turned\":%.3f,\"gas\":%.4f,\"brake\":%.4f,\"clutch\":%.4f,\"hat\":%d,\"pressed\":%u}",
			now->product, now->turned, now->gas, now->brake, now->clutch, now->hat, now->pressed);
	} else {
		snprintf(answer, length, "null");
	}
}
