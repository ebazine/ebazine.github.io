#!/bin/sh
# Starts the Karvstock Collector on Linux.
cd "$(dirname "$0")" || exit 1
case "$(uname -m)" in aarch64|arm64) p=collector-linux-arm64 ;; *) p=collector-linux-x64 ;; esac
exec "./Programs/$p"
