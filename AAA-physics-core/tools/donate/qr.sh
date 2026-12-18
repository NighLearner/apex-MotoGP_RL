#!/bin/sh
# Makes the Support card's UPI QR codes from a UPI ID: public/donate/upi-qr.png (any amount) and upi-qr-<amount>.png
# for each amount button (the amount is filled in for the payer).   sh tools/donate/qr.sh name@bank
[ -n "$1" ] || { echo "usage: sh tools/donate/qr.sh <upi id>"; exit 1; }
cd "$(dirname "$0")/../.." && mkdir -p public/donate && UV_INDEX_URL=https://pypi.org/simple UV_EXTRA_INDEX_URL= command uv run --no-config --with 'qrcode[pil]' python -c "
import sys, qrcode, urllib.parse as u
for am in ['', '49', '99', '199']:
    link = 'upi://pay?pa=' + u.quote(sys.argv[1], safe='@') + '&pn=' + u.quote('Browser GP') + (('&am=' + am + '.00') if am else '') + '&cu=INR&tn=' + u.quote('Support Browser GP')
    q = qrcode.QRCode(border=2, box_size=8, error_correction=qrcode.constants.ERROR_CORRECT_M); q.add_data(link)
    name = 'public/donate/upi-qr' + ('-' + am if am else '') + '.png'; q.make_image().save(name); print('wrote', name)" "$1"
