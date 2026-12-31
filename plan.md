# Shattered Seas plan

## Features

Now
- Admin rigging for every bet: a switch for everyone, per player (always win or lose until off), the next few bets of a player, and the admin's own results
- Live tables: Blackjack against the dealer and Texas Hold'em between players with no rake
- Lobby with every table, who is seated and who is queued; joining a full table puts you in its queue
- Chips: buy in from free cash when you sit, cash out when you leave
- Seats start at 1; the admin sets each table from 1 to 6
- Admin can sit and play, or take the dealer spot, see every card and pick the cards dealt

Later
- More table games, tournaments

## Data

- `state.rig`: `{ all, users: { id: { mode, left } } }`; mode is `win` or `lose`, left is a bet count or null for until off
- `state.tables[]`: `{ id, game, seats, seated[], queue[], dealer, round }`
  - `seated[]`: `{ id, chips, bet, cards, folded, done }`
  - `round`: phase, turn, deadline, deck, board, pot, bets for the current hand
  - `dealer`: `house` or `admin`; when `admin`, the admin can stack the deck

## Shared

- `lib/cards.js`: deck, shuffle, blackjack hand value, poker hand ranking (moved out of `lib/casino.js`)
- `lib/rig.js`: `forced(state, who)` gives win, lose or nothing and uses up a "next bets" count; every solo game and table calls it
- `lib/tables.js`: lobby, queue, seating, chips, turns, timeouts (run from the same tick as price walks)
- `docs/tables.js`: lobby and table views
- Turn length, seat limits, blinds and buy-in limits live at the top of `lib/tables.js`

## Structure

- `lib/` server rules, one file per area
- `docs/` front end, one module per page
- `test/` one test file per area

## Build order

1. `lib/cards.js` and `lib/rig.js`, then rig every solo game and add the admin rig panel
2. Blackjack tables, then Hold'em tables, with queue and chips
3. Lobby and table pages, admin dealer view
4. Tests, guide, push
