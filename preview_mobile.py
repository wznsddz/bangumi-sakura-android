"""PC Phone-Frame Previewer for Bangumi Sakura Android (412x860)."""

from __future__ import annotations

import sys
from pathlib import Path

import webview

# Reuse the clean local Bangumi client/config from sibling project if present, or fall back to local copy
APP_ROOT = Path(__file__).resolve().parent
SIBLING_DESKTOP = APP_ROOT.parent / "bangumi-desktop"
if SIBLING_DESKTOP.exists() and str(SIBLING_DESKTOP) not in sys.path:
    sys.path.insert(0, str(SIBLING_DESKTOP))

from backend.bridge import DesktopBridge
from backend.config import ConfigStore


class MobilePreviewBridge(DesktopBridge):
    """Adapts DesktopBridge signature for Android's 5-arg save_settings call."""

    def save_settings(
        self,
        access_token=None,
        domain=None,
        theme=None,
        user_agent=None,
        default_collection_layout=None,
        **kwargs,
    ):
        return super().save_settings(
            access_token=access_token,
            domain=domain,
            theme=theme,
            user_agent=user_agent,
            default_collection_layout=default_collection_layout,
        )


def main() -> None:
    data_dir = APP_ROOT / ".preview_data"
    index_file = APP_ROOT / "app" / "src" / "main" / "assets" / "web" / "index.html"

    store = ConfigStore(data_dir)
    bridge = MobilePreviewBridge(store, app_root=APP_ROOT)

    bg_color = "#151113" if store.config.theme == "dark" else "#FAF6F7"
    win = webview.create_window(
        title="Bangumi 樱花 (安卓版预览)",
        url=str(index_file),
        js_api=bridge,
        width=412,
        height=860,
        min_size=(360, 640),
        resizable=True,
        background_color=bg_color,
        text_select=True,
    )
    bridge.attach_main_window(win)

    webview.start(
        http_server=True,
        private_mode=False,
        storage_path=str(store.webview_storage_dir),
        debug="--debug" in sys.argv,
    )


if __name__ == "__main__":
    main()
