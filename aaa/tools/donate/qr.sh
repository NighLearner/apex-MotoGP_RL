#!/bin/sh
# Makes public/donate/upi-qr.png for the Support panel from a UPI ID: sh tools/donate/qr.sh name@bank
[ -n "$1" ] || { echo "usage: sh tools/donate/qr.sh <upi id>"; exit 1; }
cd "$(dirname "$0")/../.." && UV_INDEX_URL=https://pypi.org/simple UV_EXTRA_INDEX_URL= command uv run --no-config --with 'qrcode[pil]' python -c "
import sys, qrcode, urllib.parse as u
q = qrcode.QRCode(border=2, box_size=8, error_correction=qrcode.constants.ERROR_CORRECT_M)
q.add_data('upi://pay?pa=' + u.quote(sys.argv[1], safe='@') + '&pn=' + u.quote('Browser GP') + '&cu=INR&tn=' + u.quote('Support Browser GP'))
q.make_image().save('public/donate/upi-qr.png')
print('wrote public/donate/upi-qr.png')" "$1"
