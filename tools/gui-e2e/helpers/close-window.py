"""Ask the app's top-level window to close the way a window manager does when the title bar's X is pressed.

Xvfb runs without a window manager, so nothing else can deliver the close request: this sends the WM_DELETE_WINDOW client
message the toolkit turns into a normal close request (the one the app answers by flushing and quitting).
"""
import sys

from Xlib import X, display, protocol

d = display.Display()
root = d.screen().root
delete = d.intern_atom("WM_DELETE_WINDOW")
protocols = d.intern_atom("WM_PROTOCOLS")


def top_level_windows(window):
    for child in window.query_tree().children:
        if child.get_attributes().map_state == X.IsViewable and child.get_wm_protocols():
            yield child
        else:
            yield from top_level_windows(child)


sent = 0
for win in top_level_windows(root):
    if delete in win.get_wm_protocols():
        win.send_event(
            protocol.event.ClientMessage(window=win, client_type=protocols, data=(32, [delete, X.CurrentTime, 0, 0, 0])),
            event_mask=X.NoEventMask,
        )
        sent += 1
d.sync()
sys.exit(0 if sent else 1)
