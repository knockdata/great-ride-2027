// native/mac.mm: the game in a window of its own on the Mac. The page (npm run build) lies in the app's Resources/page and is answered under
// the app's own address, great-ride://page/, so nothing is served on the network and nothing is fetched from it.
#import <Cocoa/Cocoa.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <WebKit/WebKit.h>
#include "steering_wheel/steering_wheel.h"

static NSString *const SCHEME = @"great-ride";

@interface PageFiles : NSObject <WKURLSchemeHandler>
@end

@implementation PageFiles
- (void)webView:(WKWebView *)view startURLSchemeTask:(id<WKURLSchemeTask>)task {
	NSURL *address = task.request.URL;
	NSString *folder = [NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"page"];
	NSString *name = [address.path isEqualToString:@"/"] ? @"index.html" : address.path;
	NSString *file = [folder stringByAppendingPathComponent:name].stringByStandardizingPath;
	BOOL isInside = [file hasPrefix:[folder stringByAppendingString:@"/"]];
	NSData *bytes = isInside ? [NSData dataWithContentsOfFile:file options:NSDataReadingMappedIfSafe error:nil] : nil;
	NSString *kind = [file.pathExtension isEqualToString:@"js"] ? @"text/javascript"
		: [UTType typeWithFilenameExtension:file.pathExtension].preferredMIMEType ?: @"application/octet-stream";
	NSDictionary *facts = @{
		@"Content-Type": kind,
		@"Content-Length": [NSString stringWithFormat:@"%lu", (unsigned long)bytes.length],
	};
	[task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:address statusCode:bytes ? 200 : 404 HTTPVersion:@"HTTP/1.1"
		headerFields:facts]];
	[task didReceiveData:bytes ?: NSData.data];
	[task didFinish];
}

- (void)webView:(WKWebView *)view stopURLSchemeTask:(id<WKURLSchemeTask>)task {
	// answered whole already
}
@end

// the page asks for the steering wheel: [spring, push] (game/controls/steering_wheel_window.js)
@interface SteeringWheelAnswers : NSObject <WKScriptMessageHandlerWithReply>
@end

@implementation SteeringWheelAnswers
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message
	replyHandler:(void (^)(id, NSString *))reply {
	NSArray *forces = [message.body isKindOfClass:NSArray.class] && [message.body count] == 2 ? message.body : @[@0, @0];
	char answer[256];
	steering_wheel_ask([forces[0] doubleValue], [forces[1] doubleValue], answer, sizeof(answer));
	reply(@(answer), nil);
}
@end

@interface Application : NSObject <NSApplicationDelegate>
@property NSWindow *window;
@end

static void addCommand(NSMenu *menu, NSString *title, SEL action, NSString *key) {
	[menu addItemWithTitle:title action:action keyEquivalent:key];
}

static void addMenu(NSMenu *bar, NSMenu *menu) {
	NSMenuItem *item = [[NSMenuItem alloc] init];
	item.submenu = menu;
	[bar addItem:item];
}

static void makeMenus() {
	NSMenu *bar = [[NSMenu alloc] init];
	NSMenu *own = [[NSMenu alloc] initWithTitle:@"Great Ride 2027"];
	addCommand(own, @"About Great Ride 2027", @selector(orderFrontStandardAboutPanel:), @"");
	[own addItem:NSMenuItem.separatorItem];
	addCommand(own, @"Hide Great Ride 2027", @selector(hide:), @"h");
	addCommand(own, @"Quit Great Ride 2027", @selector(terminate:), @"q");
	addMenu(bar, own);
	NSMenu *window = [[NSMenu alloc] initWithTitle:@"Window"];
	addCommand(window, @"Close", @selector(performClose:), @"w");
	addCommand(window, @"Minimize", @selector(performMiniaturize:), @"m");
	addCommand(window, @"Enter Full Screen", @selector(toggleFullScreen:), @"f");
	addMenu(bar, window);
	NSApp.mainMenu = bar;
}

@implementation Application
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
	makeMenus();
	WKWebViewConfiguration *how = [[WKWebViewConfiguration alloc] init];
	[how setURLSchemeHandler:[[PageFiles alloc] init] forURLScheme:SCHEME];
	[how.userContentController addScriptMessageHandlerWithReply:[[SteeringWheelAnswers alloc] init] contentWorld:WKContentWorld.pageWorld
		name:@"steering_wheel"];
	how.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
	WKWebView *view = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:how];
	view.underPageBackgroundColor = [NSColor colorWithSRGBRed:16 / 255.0 green:18 / 255.0 blue:20 / 255.0 alpha:1];
	if (@available(macOS 13.3, *)) {
		view.inspectable = YES;
	} else {
		// always so there
	}
	self.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1280, 720)
		styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
		backing:NSBackingStoreBuffered defer:NO];
	self.window.title = @"Great Ride 2027";
	self.window.minSize = NSMakeSize(720, 440);
	self.window.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
	self.window.contentView = view;
	[self.window center];
	[self.window makeKeyAndOrderFront:nil];
	[self.window makeFirstResponder:view];
	[view loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:[SCHEME stringByAppendingString:@"://page/"]]]];
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)application {
	return YES;
}
@end

int main() {
	@autoreleasepool {
		Application *application = [[Application alloc] init];
		NSApplication.sharedApplication.delegate = application;
		[NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
		[NSApp run];
	}
	return 0;
}
