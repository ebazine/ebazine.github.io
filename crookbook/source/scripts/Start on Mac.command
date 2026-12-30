#!/bin/bash
# Starts the Records Collector on a Mac.
cd "$(dirname "$0")" || exit 1
if [ "$(uname -m)" = "arm64" ]; then p=collector-mac-apple-silicon; else p=collector-mac-intel; fi
exec "./Programs/$p"
