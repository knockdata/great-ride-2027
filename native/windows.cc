// native/windows.cc: the game in a window of its own on Windows. The page (npm run build) lies in the folder page beside the program, and the
// web view reads it from there as https://great-ride.example/, so nothing is served on the network and nothing is fetched from it.
#include "webview/webview.h"
#include "steering_wheel/steering_wheel.h"
#include <windows.h>
#include <dwmapi.h>
#include <cstdio>
#include <string>

static const wchar_t *PLACE = L"great-ride.example";
static const int DARK_TITLE = 20;

static std::wstring pageFolder() {
	wchar_t program[MAX_PATH] = L"";
	GetModuleFileNameW(nullptr, program, MAX_PATH);
	std::wstring text = program;
	return text.substr(0, text.find_last_of(L'\\')) + L"\\page";
}

static bool readPageFrom(webview::webview &window, const std::wstring &folder) {
	auto *controller = (ICoreWebView2Controller *)window.browser_controller().value();
	ICoreWebView2 *view = nullptr;
	ICoreWebView2_3 *newer = nullptr;
	bool isRead = SUCCEEDED(controller->get_CoreWebView2(&view)) &&
		SUCCEEDED(view->QueryInterface(IID_ICoreWebView2_3, (void **)&newer)) &&
		SUCCEEDED(newer->SetVirtualHostNameToFolderMapping(PLACE, folder.c_str(), COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY_CORS));
	if (newer) {
		newer->Release();
	}
	if (view) {
		view->Release();
	}
	return isRead;
}

static void shapeWindow(HWND window) {
	HICON icon = LoadIconW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(1));
	SendMessageW(window, WM_SETICON, ICON_BIG, (LPARAM)icon);
	SendMessageW(window, WM_SETICON, ICON_SMALL, (LPARAM)icon);
	BOOL dark = TRUE;
	DwmSetWindowAttribute(window, DARK_TITLE, &dark, sizeof(dark));
}

// the page asks for the steering wheel: [spring, push] (game/controls/steering_wheel_window.js)
static std::string answerWheel(const std::string &forces) {
	double spring = 0;
	double push = 0;
	char answer[256];
	sscanf(forces.c_str(), "[%lf,%lf]", &spring, &push);
	steering_wheel_ask(spring, push, answer, sizeof(answer));
	return answer;
}

int WINAPI WinMain(HINSTANCE, HINSTANCE, LPSTR, int) {
	int outcome = 0;
	try {
		webview::webview window(false, nullptr);
		window.set_title("Great Ride 2027");
		window.set_size(1280, 720, WEBVIEW_HINT_NONE);
		shapeWindow((HWND)window.window().value());
		window.bind("great_ride_steering_wheel", answerWheel);
		if (readPageFrom(window, pageFolder())) {
			window.navigate("https://great-ride.example/index.html");
			window.run();
		} else {
			throw webview::exception{WEBVIEW_ERROR_MISSING_DEPENDENCY, "the web view is too old"};
		}
	} catch (const webview::exception &) {
		MessageBoxW(nullptr, L"Great Ride needs Microsoft Edge WebView2. Install or update it, then open the game again.", L"Great Ride 2027",
			MB_ICONINFORMATION);
		outcome = 1;
	}
	return outcome;
}
