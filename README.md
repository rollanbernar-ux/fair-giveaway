# Fair Giveaway

[Русская версия](README.ru.md)

A web page for running a comment giveaway on Instagram. Paste the comments, and it
counts the entrants, merges repeats, applies your rules and draws a winner. It also
gives you a record, so that anyone can repeat the computation and check the winner.

It works on a phone, needs no installation and no account, and keeps the list on your
device. The interface is in Russian and English.

This is version 0.1. See [What is not finished](#what-is-not-finished).

## How to use it

Open `index.html` in a browser, or put the folder on any static hosting.

1. **Paste the list.** One comment per line, the account name first. Cells copied from a
   spreadsheet and CSV files with `username`, `comment` and `city` columns also work.
   The page does not collect comments from Instagram, you bring them yourself.
2. **Set the rules.** The number of tagged friends, winners and reserves, cities or other
   groups (each one gets its own winner), and accounts that do not take part.
3. **Look through the people.** Everyone who does not take part is shown with the reason.
   Similar names are pointed out. You decide whether they are one person.
4. **Draw.** There are two ways:
   - *From this phone, right now.* Fast, but viewers have to trust that you drew once.
   - *From a public source, at a set time.* The page locks the list and gives you its code.
     You publish the code in advance. At the set time the winner is decided by a number
     from [drand](https://drand.love), a public network that nobody can steer or predict.
5. **Publish the result**, and give the record to anyone who wants to check it.

One person is one entrant, however many comments they wrote. Tagged friends are counted
over all of a person's comments, each friend once.

## What the record proves

| | From the phone | From the public source |
|---|---|---|
| The winner really follows from the list and the number | yes | yes |
| The list was not changed after its code was published | yes | yes |
| The organiser did not draw again until they liked the winner | no | yes, if the code and the time were published in advance |
| The list was complete and honest in the first place | no | no |

The last line matters: no program can tell whether the organiser left somebody out before
locking the list. Entrants can look for themselves in the record.

The record holds the names of all entrants. Think about whether they agreed to that before
you publish it.

## How the winner is computed

This is all that is needed to write your own checker. There is one in Python,
[`tools/verify.py`](tools/verify.py), written separately from the page.

1. The list code is the SHA-256 of this UTF-8 text, each line ending with `\n`. Accounts are
   in alphabetical order inside each group.

   ```
   fair-draw/1
   title=<name of the giveaway>
   source=device            (or: source=drand <chain hash> <round>)
   winners=<number>
   reserves=<number>
   group=<name of the group, may be empty>
   <account>
   <account>
   ...
   ```
2. The random value is 64 hex digits: 32 bytes from the phone's own cryptographic generator,
   or the `randomness` of the drand round.
3. For each place in each group, take the first 16 hex digits of
   `SHA-256("<random>|<list code>|<group index>|<place>|<attempt>")` as a number `x`, with all
   indexes from 0. For `n` accounts left, if `x` is not below the largest multiple of `n`
   within 2^64, add one to `attempt` and repeat. Otherwise take account `x mod n` out of the
   list. Winners are filled first, then reserves.

## Tests

```
npm test
```

Needs Node 20 or newer and nothing else. The Python checker is tested against the page's code
when Python 3 is present. The names in the tests and examples are invented.

## What is not finished

- **The public number has not been fetched live yet.** It was tested with stand-in answers and
  with one real drand number. The address is the one drand's own client uses. If the page cannot
  get the number, it gives a link and a field to paste the answer by hand.
- The page compares the number with its signature hash, but does not verify the signature
  itself. For full certainty compare the number on another drand server.
- It was tested in Chromium at phone sizes, not on a real iPhone or in Safari and Firefox.
- Reading a copied Instagram comments page is a guess at its layout, tested on invented samples.
  Compare the number of comments. A CSV or a spreadsheet is more reliable.
- In "name comment" lists, a comment that runs over several lines may be split. The second line
  then shows up as an unreadable line or, if it starts with a Latin word, as another account.
- `.xlsx` files are not read. Copy the cells instead.
- There is no closing time for comments, no required word, and no Kazakh interface.
- The page cannot see whether somebody follows you or whether an account is real. Check the
  winner yourself.

## Licence

[MIT](LICENSE): anyone may use, change and share the code, keeping the author's notice.

The first version was written with the help of an AI assistant. The project is not connected
with Instagram, Meta or drand.
