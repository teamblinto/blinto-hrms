# Shift reminders and clock-in alerts over Telegram

Two separate things, switched separately, over one bot.

## Clock-in announcements

Every clock-in and clock-out is posted twice: once to the office group, if one is connected,
and once to the person who clocked, as a receipt.

```
🟢 Mukta Rahman clocked in at 8:42 am        → the group
✅ You clocked in at 8:42 am                  → Mukta
```

The group is told **who and when, never how late**. That is deliberate and it matches a
decision made elsewhere in the product: the Late Today panel is HR-only, and somebody's own
minutes appear on their own dashboard card, because lateness is a person's record rather than
a shared fact about the day. A feed that added "12m late" beside a name would undo that in the
one place every colleague reads.

Somebody who has connected their own chat is mentioned with a `tg://user?id=` link, so the
name pings them; everybody else appears in bold. Both read the same in the chat.

Driven by the event the attendance service already emits, so a clock-in from the dashboard and
one entered by HR both announce themselves, and the clock-in path knows nothing about Telegram.
A failure is logged and swallowed — the clock-in has already been recorded and answered, and a
Telegram outage must not turn somebody's arrival into an error.

### Connecting the group

An administrator, from **Settings → Reminders → Group feed**. A bot is only ever told which
chat it is in by somebody messaging it there, so the group has to identify itself, and there
are two ways through:

- **Connect a group** opens Telegram's `?startgroup=` chooser, which adds the bot to the group
  you pick and delivers the command there — joining and identifying in one step.
- If the bot is **already in the group**, that flow does not re-add it, so the screen also
  gives you `/start <token>` to paste into the group.

Either way the bot replies "Clock-ins and clock-outs will be posted here." Sending `/stop` in
the group unbinds it, and so does removing the bot — the next failed post reads that as the
instruction it is and disconnects.

The token is marked as a group token when it is minted, and the binding re-checks that the
person who asked still holds `config:settings`. Without that, any employee's personal connect
link, pasted into a group, would repoint the whole organisation's feed.

## Shift reminders

Four messages a day, to whoever has connected a chat:

| When                                           | Who gets it                  |
| ---------------------------------------------- | ---------------------------- |
| The shift starts                               | Anybody with no clock-in yet |
| A configurable wait later (default 30 minutes) | Anybody with no clock-in yet |
| The shift ends                                 | Anybody still clocked in     |
| A configurable wait later (default 30 minutes) | Anybody still clocked in     |

Every one of the four is addressed by where somebody stands rather than by the clock: the
morning pair goes to whoever has nothing recorded yet, the evening pair to whoever is still
clocked in. Anybody else has already done the thing the message would ask of them, and a
reminder to do something already done is what teaches people to mute the channel -- after
which they miss the one that mattered. The shift-start message once went to everybody
expected that day, so an employee at their desk since ten past eight was told at half past to
clock in.

Nothing is sent on a declared holiday, on a weekday the person's attendance policy does not
work, or while they are on approved leave. Somebody who clocked in anyway on a day they had
booked off counts as at work, and still gets the clock-out reminders — a session left open is
closed automatically and lands in HR's review queue, which is the thing worth avoiding.

The shift times come from the attendance policy in force for that employee on that date, not
from a reminder setting. An organisation running two shifts therefore gets two sets of
timings for free, moving a shift moves its reminders with it, and there is no second copy of
the working day to drift out of step.

**In force is not the same as latest.** A policy change is saved as a version that starts on a
chosen date, so the newest version is often a day that has not arrived yet. Reminders use the
version covering the date they are being sent for -- `effectiveFrom <= date < effectiveTo` --
and so does lateness. **Settings → Shift & Working Days** shows that same version, with any
change queued behind it named separately and dated.

Getting this wrong is what produced the one bug worth recording here: the settings screen read
the highest version number rather than the one in force, so it showed a shift ending at 5pm
while reminders were still being sent against the 4:45pm version that actually applied. The
message arrived fifteen minutes "early" and every screen agreed with the wrong answer. Saving a
change dated **today** now applies it immediately, and a change dated later is rewritten rather
than stacked on if it has not started -- so a mistake can be corrected before it takes effect.

## Setting up the bot

Create a bot by messaging [@BotFather](https://t.me/BotFather) on Telegram with `/newbot`,
then paste the token it gives you into **Settings → Reminders → Telegram bot**. An
administrator only: the token can send as the bot to every employee who has connected a chat,
which makes it a credential rather than a preference, so it is guarded by `config:settings`
while HR keeps the two waits beside it.

Nothing needs restarting. The token is verified with Telegram before it is stored — a typo is
refused while the administrator is still looking at the field, rather than discovered days
later by an employee whose reminders never arrived — and the polling loop picks it up on its
next turn.

`TELEGRAM_BOT_TOKEN` in the API environment still works and is the fallback when no token has
been saved, so a deployment can arrive already configured. A token saved in settings takes
precedence, and the screen says which of the two is in use: one from the environment cannot be
removed from a browser, so no Remove button is offered for it.

The bot's `@username` is never configured. The API asks Telegram for it, so the connect link
cannot end up pointing at a different bot than the token belongs to.

The token itself is never returned by any endpoint. The settings response publishes whether a
bot is configured and its public username, and the audit entry recording a change stores the
bot rather than the credential.

Without a token nothing is scheduled, nobody can connect a chat, and both the settings screen
and the profile card say so rather than showing controls that appear to work.

## How somebody connects

The application cannot reach a Telegram account it has never been messaged from — a bot only
learns a chat id when a person messages it, and a chat id is not something anybody could type
into a form. So the exchange runs the only way it can:

1. **Profile → Shift reminders → Connect Telegram.** This mints a single-use token and opens
   `https://t.me/<bot>?start=<token>`.
2. **Press Start in Telegram.** Telegram delivers `/start <token>` to the bot along with the
   chat id, and the two halves meet: the bot replies confirming the connection.
3. **Back in the app, press "I have pressed Start"** to re-read the session.

The token is a bearer credential for that person's notifications, so it is random, expires in
fifteen minutes, is single-use, and asking for a new one invalidates the last. One Telegram
account can be connected to one employee.

Sending `/stop` to the bot disconnects, and so does the Disconnect button. Blocking the bot
has the same effect: Telegram reports the chat as gone, and the API clears the stored id
rather than failing identically every day.

## How it is scheduled

`ShiftReminderService` runs every minute and fires whatever became due since the last pass,
within a five-minute catch-up window. Matching the current minute exactly would silently drop
a day's reminders whenever a minute is missed — a restart, a deploy, a slow query — and
nobody notices a message that never came. Past the window a reminder is dropped rather than
sent late: "your shift is starting" arriving forty minutes afterwards is worse than nothing.

That is only safe because sending is idempotent. `reminder_deliveries` has a unique key on
(employee, kind, date), and the row is **claimed before the message goes out**: exactly one
caller wins the insert and everybody else stops. Recording after sending instead would turn a
slow write into a duplicate message.

The decision itself — which of the four are due, and whether each still applies — is
[`due-reminders.ts`](../apps/api/src/modules/reminders/due-reminders.ts), a pure function
with no database, clock or bot in it. That is where to look, and where the tests are.

## Polling, not webhooks

The bot reads its updates by long-polling Telegram rather than exposing a webhook. A webhook
is a public endpoint anybody may post to, has to be registered against one URL, and makes
local development depend on a tunnel. Polling makes the bot an outbound client of an
authenticated API: a laptop and the production host behave identically and nothing new is
exposed. The cost is one held-open request at a time.

One consequence worth knowing: like the SSE notification stream, this assumes a single API
process. Two replicas would both poll and both fire the scheduler — the delivery table stops
the duplicate _messages_, but the polling would race for updates. Running more than one
instance means moving to a webhook or electing a leader.
