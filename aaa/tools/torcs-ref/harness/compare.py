#!/usr/bin/env python3
"""Compare two harness CSV files (same scenario): largest absolute difference per column,
and the first time each column differs by more than its limit.

  compare.py a.csv b.csv [limit]      limit defaults to 0.05 (angles are compared wrapped)
"""
import csv, math, sys

a = list(csv.reader(open(sys.argv[1])))
b = list(csv.reader(open(sys.argv[2])))
limit = float(sys.argv[3]) if len(sys.argv) > 3 else 0.05
head = a[0]
if head != b[0]:
    sys.exit("headers differ")
if len(a) != len(b):
    print("row counts differ: %d vs %d (comparing the common part)" % (len(a) - 1, len(b) - 1))
worst = [0.0] * len(head)
worst_t = [0.0] * len(head)
first = [None] * len(head)
for ra, rb in zip(a[1:], b[1:]):
    t = float(ra[0])
    for i in range(1, len(head)):
        d = abs(float(ra[i]) - float(rb[i]))
        if head[i] == "yaw":
            d = min(d, abs(2 * math.pi - d))
        if d > worst[i]:
            worst[i], worst_t[i] = d, t
        if first[i] is None and d > limit:
            first[i] = t
print("%-8s %12s %8s   first t with diff > %g" % ("column", "max |diff|", "at t", limit))
for i in range(1, len(head)):
    print("%-8s %12.6f %8.2f   %s" % (head[i], worst[i], worst_t[i], "-" if first[i] is None else "%.2f" % first[i]))
