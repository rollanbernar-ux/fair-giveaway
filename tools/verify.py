#!/usr/bin/env python3
"""Checks a record of a draw without the page: a second, separate implementation.

    python3 verify.py record.json

Needs only Python 3.8+. For a drand draw also compare the printed number with the
"randomness" line at the printed address.
"""
import hashlib
import json
import sys


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def fingerprint(r):
    s = r["source"]
    source = "drand {} {}".format(s["chain"], s["round"]) if s["type"] == "drand" else "device"
    lines = [r["format"], "title=" + r["title"], "source=" + source,
             "winners={}".format(r["winners"]), "reserves={}".format(r["reserves"])]
    for g in r["groups"]:
        lines.append("group=" + g["name"])
        lines += g["entrants"]
    return sha("\n".join(lines) + "\n")


def draw(r, code):
    out = []
    for gi, g in enumerate(r["groups"]):
        left = [{"user": u, "number": i + 1} for i, u in enumerate(g["entrants"])]
        places = []
        while left and len(places) < r["winners"] + r["reserves"]:
            limit = 2**64 - 2**64 % len(left)
            attempt = 0
            while True:
                value = int(sha("{}|{}|{}|{}|{}".format(r["random"], code, gi, len(places), attempt))[:16], 16)
                if value < limit:
                    break
                attempt += 1
            places.append(left.pop(value % len(left)))
        out.append({"group": g["name"], "winners": places[:r["winners"]], "reserves": places[r["winners"]:]})
    return out


def main():
    with open(sys.argv[1], encoding="utf-8") as f:
        r = json.load(f)
    code = fingerprint(r)
    everyone = [u for g in r["groups"] for u in g["entrants"]]
    checks = {
        "every entrant is listed once": len(set(everyone)) == len(everyone),
        "lists are in alphabetical order": all(g["entrants"] == sorted(g["entrants"]) for g in r["groups"]),
        "the list matches its code": code == r["fingerprint"],
        "the winners follow from the number": draw(r, code) == r["result"],
    }
    for name, ok in checks.items():
        print("ok  " if ok else "FAIL", name)
    print("list code:", code)
    if r["source"]["type"] == "drand":
        print("number:   ", r["random"])
        print("compare:   https://api.drand.sh/{}/public/{}".format(r["source"]["chain"], r["source"]["round"]))
    sys.exit(0 if all(checks.values()) else 1)


if __name__ == "__main__":
    main()
