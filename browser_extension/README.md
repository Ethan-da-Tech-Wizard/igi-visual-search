# Igi Visual Navigator (Chromium)

This extension indexes *rendered pixels*, including canvas, image-only scans and
remote viewers. It scrolls the current tab, sends each frame over Chromium's
native-messaging channel to the local Tesseract bridge, and remembers the
scroll offset for each OCR result. No images or OCR text are saved to disk.

Load `browser_extension/` as an unpacked extension in `chrome://extensions`
(Developer mode). Install the native-host manifest in Chromium's
`NativeMessagingHosts` directory, pointing at `native_host.py`; its allowed
origin must be the extension ID Chromium assigns after loading. Then use the
extension command `Ctrl+Shift+Y` while the browser page is focused.

On this workstation, `Super+Ctrl+F` routes to that command when Chromium is
focused and to native Igi everywhere else. The finder keeps a single scan per
tab, disables typing while it indexes, restores the original scroll position,
then focuses the field. Enter/Down and Up move through matches; Escape closes
the finder.

The bridge performs OCR only in memory. On Wayland builds that return a
desktop-sized browser capture, it crops to the precise document viewport before
OCR so browser matches and highlights cannot come from another window.
