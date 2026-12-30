#!/bin/sh
# Optional local PTP shutter. Configure the camera for one JPEG per exposure.
set -eu
[ "$#" -eq 1 ] && [ "$1" = capture ] || exit 64
exec gphoto2 --quiet --keep --capture-image-and-download --stdout
