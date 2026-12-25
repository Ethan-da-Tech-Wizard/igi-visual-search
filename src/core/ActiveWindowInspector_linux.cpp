// ==============================================================================
// Program: ActiveWindowInspector_linux.cpp
// Programmer: Ethan-da-Tech-Wizard
// Last Modified: November 18, 2026
// Purpose: Queries active desktop window hierarchies, identifying frontmost application process IDs, window titles, and bounding geometry across platform-specific desktop APIs.
// ==============================================================================

#include "core/ActiveWindowInspector.h"

#include <cmath>
#include <QDir>
#include <QByteArray>
#include <QFile>
#include <QGuiApplication>
#include <QRect>
#include <QScreen>
#include <QString>
#include <QVariant>

#include <X11/Xlib.h>
#include <X11/Xatom.h>
#include <X11/Xutil.h>

// Prevent X11 macro pollution from breaking Qt and standard library
#undef None
#undef Status
#undef Bool
#undef True
#undef False

namespace igi::core {

namespace {

// Xlib's default error handler terminates the process for a stale Xwayland
// window id.  That is normal when focus belongs to a native Wayland surface,
// so turn it into a failed optional inspection instead.
int ignoreXError(Display*, XErrorEvent*) {
    return 0;
}

class XErrorTrap final {
public:
    explicit XErrorTrap(Display* display)
        : display_(display), previous_(XSetErrorHandler(ignoreXError)) {}

    ~XErrorTrap() {
        if (display_) {
            XSync(display_, 0);
        }
        XSetErrorHandler(previous_);
    }

private:
    Display* display_;
    XErrorHandler previous_;
};

} // namespace

std::optional<ActiveWindowInfo> queryActiveWindow() {
    // Hyprland/Wayland does not expose a focused toplevel through X11.  Xwayland
    // can return a stale window id here; subsequent Xlib calls then invoke its
    // default fatal error handler (BadWindow) and terminate Igi.  Let the
    // capture layer take its Wayland-safe full-screen path instead.
    const QByteArray sessionType = qgetenv("XDG_SESSION_TYPE");
    if (sessionType.compare("wayland", Qt::CaseInsensitive) == 0 ||
        !qgetenv("WAYLAND_DISPLAY").isEmpty()) {
        return std::nullopt;
    }

    Display* dpy = XOpenDisplay(nullptr);
    if (!dpy) {
        return std::nullopt;
    }
    XErrorTrap xErrorTrap(dpy);

    Window root = DefaultRootWindow(dpy);
    Window active_win = 0;

    // Get active window using _NET_ACTIVE_WINDOW property on the root window
    Atom active_window_atom = XInternAtom(dpy, "_NET_ACTIVE_WINDOW", 0);
    Atom actual_type;
    int actual_format;
    unsigned long nitems;
    unsigned long bytes_after;
    unsigned char* prop = nullptr;

    if (XGetWindowProperty(dpy, root, active_window_atom, 0, 1, 0, XA_WINDOW,
                           &actual_type, &actual_format, &nitems, &bytes_after, &prop) == 0 && prop) {
        if (nitems > 0) {
            active_win = *reinterpret_cast<Window*>(prop);
        }
        XFree(prop);
    }

    // Fallback: request input focus
    if (active_win == 0) {
        int revert_to = 0;
        XGetInputFocus(dpy, &active_win, &revert_to);
    }

    if (active_win == 0 || active_win == root) {
        XCloseDisplay(dpy);
        return std::nullopt;
    }

    // Query window attributes (geometry)
    XWindowAttributes attr;
    if (XGetWindowAttributes(dpy, active_win, &attr) == 0) {
        XCloseDisplay(dpy);
        return std::nullopt;
    }

    // Translate window-relative origin (0, 0) to root-relative coordinates
    int abs_x = 0, abs_y = 0;
    Window child = 0;
    XTranslateCoordinates(dpy, active_win, root, 0, 0, &abs_x, &abs_y, &child);

    // X11 returns physical display pixels. Convert to Qt logical desktop points.
    double dpr = 1.0;
    const auto screens = QGuiApplication::screens();
    for (QScreen* s : screens) {
        if (s) {
            QRect physGeo(
                static_cast<int>(std::round(s->geometry().x() * s->devicePixelRatio())),
                static_cast<int>(std::round(s->geometry().y() * s->devicePixelRatio())),
                static_cast<int>(std::round(s->geometry().width() * s->devicePixelRatio())),
                static_cast<int>(std::round(s->geometry().height() * s->devicePixelRatio()))
            );
            if (physGeo.contains(abs_x, abs_y)) {
                dpr = s->devicePixelRatio();
                break;
            }
        }
    }
    if (dpr <= 0.0) {
        dpr = QGuiApplication::primaryScreen() ? QGuiApplication::primaryScreen()->devicePixelRatio() : 1.0;
    }

    int logX = static_cast<int>(std::round(abs_x / dpr));
    int logY = static_cast<int>(std::round(abs_y / dpr));
    int logW = static_cast<int>(std::round(attr.width / dpr));
    int logH = static_cast<int>(std::round(attr.height / dpr));

    ActiveWindowInfo info;
    info.bounds = QRect(logX, logY, logW, logH);

    // Query window process ID via _NET_WM_PID
    Atom pid_atom = XInternAtom(dpy, "_NET_WM_PID", 0);
    prop = nullptr;
    if (XGetWindowProperty(dpy, active_win, pid_atom, 0, 1, 0, XA_CARDINAL,
                           &actual_type, &actual_format, &nitems, &bytes_after, &prop) == 0 && prop) {
        if (nitems > 0) {
            info.pid = static_cast<pid_t>(*reinterpret_cast<unsigned long*>(prop));
        }
        XFree(prop);
    }

    // Query class names for App name & Bundle ID mapping
    XClassHint classHint;
    if (XGetClassHint(dpy, active_win, &classHint) != 0) {
        if (classHint.res_class) {
            info.appName = QString::fromUtf8(classHint.res_class);
            XFree(classHint.res_class);
        }
        if (classHint.res_name) {
            info.bundleId = QString::fromUtf8(classHint.res_name);
            XFree(classHint.res_name);
        }
    }

    // Fallback: use window title if appName is still blank
    if (info.appName.isEmpty()) {
        Atom name_atom = XInternAtom(dpy, "_NET_WM_NAME", 0);
        prop = nullptr;
        if (XGetWindowProperty(dpy, active_win, name_atom, 0, 1024, 0, XInternAtom(dpy, "UTF8_STRING", 0),
                               &actual_type, &actual_format, &nitems, &bytes_after, &prop) == 0 && prop) {
            if (nitems > 0) {
                info.appName = QString::fromUtf8(reinterpret_cast<char*>(prop));
            }
            XFree(prop);
        }
    }

    XCloseDisplay(dpy);

    // Read open file descriptors of the PID to detect if a PDF is opened
    if (info.pid > 0) {
        QDir fdDir(QStringLiteral("/proc/%1/fd").arg(info.pid));
        if (fdDir.exists()) {
            QStringList entries = fdDir.entryList(QDir::Files | QDir::NoDotAndDotDot);
            for (const QString& entry : entries) {
                QString target = QFile::symLinkTarget(fdDir.absoluteFilePath(entry));
                if (target.endsWith(QStringLiteral(".pdf"), Qt::CaseInsensitive)) {
                    info.documentPath = target;
                    break;
                }
            }
        }
    }

    return info;
}

} // namespace igi::core
