#!/bin/sh
# Shows the AGAP app full-screen on the 7" Touch Display 2 (add to the desktop autostart).
exec chromium-browser --kiosk --noerrdialogs --disable-infobars --incognito \
  "http://localhost/?broker=ws://localhost:9001"
