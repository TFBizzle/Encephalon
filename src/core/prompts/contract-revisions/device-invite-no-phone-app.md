# No phone card where the build has no phone app

From the follow-up to switching the phone app off in a build that ships none: Settings and the terminal command stopped offering a phone there, but the first mate was still told it could pair one, and its card opened a code for an app that cannot read this build's links.

Where the run does not offer the phone app, the device-invite line no longer describes `how: "phone"`.
In its place it says that this build has no phone app and pairs no phone, that the first mate tells the captain so when they ask to connect one, and that `how: "phone"` is refused.
Passing `how: "phone"` there puts up no card: the refusal says that this build has no phone app, to tell the captain so, and that a computer can still be added.
Every other way of the action is served and offered as before.
Where the run offers the phone app, the line and the card are unchanged.

The value's shape keeps `"phone"`, so the first mate hears a reason it can pass on instead of a shape error.

Home: the device-invite line of the action catalog, and the refusal of its offer.
Where the run offers no phone app the line grows by about 10 tokens; the refusal is about 30 tokens, heard only on a refused call.

`node scripts/served-sentences.ts` marks no removed or altered sentence, since the line is served from the action catalog and not from the prompt.
