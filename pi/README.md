# theBAE printer station (Raspberry Pi)

The two Phomemo D530 Pro label printers plug into a Raspberry Pi instead of a
Mac. The Pi runs the theBAE Bridge in **printer** mode: it picks up every print
job from theBAE (4×6 shipping labels, 2×1 box and plant stickers) and prints it.

Phomemo's D530 driver is Mac/Windows only, so the bridge turns each label PDF
into the printer's own language (TSPL) itself — the same commands the Mac
driver sends (`mac-app/bridge/tspl.js`). The CUPS queues on the Pi are raw.

## Set up a new Pi

1. **Flash the SD card** with Raspberry Pi Imager:
   - Device: Raspberry Pi 5 · OS: **Raspberry Pi OS (64-bit)**
   - Edit settings → hostname `thebae-printer`, a username + password,
     Wi-Fi (or use Ethernet), **Services → Enable SSH (password)**.
2. Put the card in the Pi, plug in **both printers** (any USB ports), turn
   everything on, wait ~2 minutes for the first boot.
3. On a **Mac that runs theBAE Bridge** (same network), open Terminal and run
   (use the username you set in Imager):

   ```
   curl -fsSL https://raw.githubusercontent.com/dyeone/theBAE-Inventory/main/pi/setup-from-mac.sh | bash -s -- <username>@thebae-printer.local
   ```

   It copies the theBAE connection settings from that Mac (the token is never
   shown), installs everything on the Pi, and asks you to:
   - type the Pi's password (for SSH, then once more for `sudo`)
   - **unplug the 2×1 sticker printer** for a moment, so it knows which
     printer is which, then plug it back in
   - print a test label on each printer
4. **Once the Pi has printed its test labels, stop the Macs from printing:**
   - a Mac that drives the Palmstreet phone → set *This machine's role* to
     **Palmstreet** (phone only) and click **Save role**. From app 0.2.33 that
     restarts the bridge with the new role; on older versions also click
     **Restart**, or the bridge keeps taking print jobs until its next start;
   - any other Mac (role **Printer** or **Everything**) → stop its bridge (Stop
     in theBAE Bridge, or quit the app). Don't set it to Palmstreet: with no
     phone attached it would take phone jobs it can't do.

   Otherwise a Mac keeps taking print jobs for printers that are no longer
   plugged into it, and those labels never print.
5. **Keep labels at the Pi for good:** in theBAE (as an admin), open your
   name menu at the top right → **Shipping Settings** → **Label printers** →
   turn on *Labels print only at the printer station* → Save. From then on the server gives labels to the Pi alone; a
   Mac never gets one, whatever its role is set to. (The switch only turns on
   while the Pi is checking in — it shows when the Pi last did.)

Nothing changes on the iPads — they keep printing to **Shipping desk
printers**.

## Day to day

| | |
|---|---|
| Live log | `journalctl -u thebae-bridge -f` |
| Printers and queued jobs | `lpstat -t` |
| Redo the printer setup (swapped a printer) | `sudo thebae-printers` |
| Test labels | `sudo thebae-printers --test` |
| Restart the bridge | `sudo systemctl restart thebae-bridge` |
| Darkness (0–15, shipping default 2) | edit `SHIPPING_DENSITY` / `LABEL_DENSITY` in `/etc/thebae-bridge/bridge.env`, then restart |
| Pi down for a while, print from a Mac | turn *Labels print only at the printer station* off (Shipping Settings), set that Mac's role to Printer or Everything |

The bridge starts at boot, restarts itself if it stops, and pulls the latest
code from GitHub every time it starts (and nightly at 4:30).

Run the installer again any time to repair or update — it keeps the settings:
`sudo bash /opt/thebae-bridge/pi/install.sh`.
