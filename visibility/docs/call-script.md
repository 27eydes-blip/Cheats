# Call script

The Call tab in the Command Center shows this script beside each lead, filled in with the business, the owner, the city and lines for the caller's niche. The words live in `src/cc/script.js`; change them there, then run `node scripts/call-script-docs.mjs` to rewrite this page. Read it out loud a few times until it sounds like you.

## Why it is built this way

- **Say who you are and why you are calling, right away.** In Gong's study of hundreds of millions of cold calls, stating the reason for the call roughly doubled the success rate. "Did I catch you at a bad time?" was the worst opener measured (about 2% success).
- **Own the cold call and ask for 30 seconds.** The "permission-based" opener ("this is a cold call, can I take 30 seconds to tell you why I called?") scored about 11%, five times "bad time?".
- **Be specific.** Every call uses a line written for their trade, and invites the owner to ask ChatGPT about their own city. Callers don't run the free check (owners only), so never say you checked or found anything on their website.
- **Do not pitch the front desk.** Ask them for directions to the owner, politely and honestly, and get a name and a time.
- **Sell the free test drive, not the plan.** The only goal is a free 15-minute video call with our team. Never say a price (it depends on what they want done, covered on the call) and never name the owners. Ask with two specific times, confirm the email, name and phone number before hanging up.
- **Confirm it out loud before you book.** Get their real first name, read back the day, time, name and email, and book only after a clear yes. A meeting booked without a name or a spoken yes is the one most likely to be a no-show.
- **Let them talk.** Successful cold calls are about twice as long as failed ones.
- **Never leave your own cell number on a voicemail.** A callback to a personal phone is lost the day that caller stops calling. The voicemail gives the business line when there is one, and the website when there is not.

Sources: [Gong: best and worst cold call openers](https://www.gong.io/blog/the-best-and-worst-cold-call-openers-backed-by-data-from-300m-calls), [Gong: cold call stats](https://www.gong.io/blog/cold-call-stats), [Gong: top cold call objections](https://www.gong.io/blog/we-found-the-top-objections-across-300m-cold-calls-heres-how-to-handle-them-all), [Kixie: calling medical and dental practices past the front desk](https://www.kixie.com/sales-blog/cold-calling-medical-dental-practices/).

Placeholders: {business}, {owner}, {city}, {caller}; {pro}, {customers}, {search}, {hook} and {question} come from the niche table at the end; {callback} is how a voicemail ends. Right now it reads: "I'll try you again later this week, or you can look us up at gleydemarketing.com."

## Before you dial (20 seconds)

- Check the pill on the lead card says OK to call.
- Look at the lead card for 10 seconds: what they do and their city. Never tell them you checked or tested their website.
- Have two real open times ready (tap Meeting booked to see them). Holidays can't be booked.
- Stand up and smile. People hear it.

## If the front desk answers

> Hi, this is {caller} with Gleyde Marketing. I'm hoping you can point me in the right direction. Who looks after how {business} shows up online, like your website and Google listing? Is that the owner?

> Great, what's their first name? ... Are they around for a quick minute?

## If the front desk asks what it's about

> Sure. More people now ask ChatGPT or Google's AI for {search} in {city}, and we help local businesses show up in those answers. I'd like a minute with the owner to see if a free 15-minute look is worth it. Is now OK, or when's the best time to catch them?

## If the owner is out

> No problem. When's the best time to catch them? ... And what's their first name? ... Is there a better number to reach them on?

> Then log Callback with that time and their name. Thank them by name: front desks remember polite callers.

## Opener (the owner is on the line)

> Hi {owner}, this is {caller} with Gleyde Marketing. I'll be honest, this is a cold call. Can I take 30 seconds to tell you why I called, and then you can tell me if it's worth talking?

> (Wait for a yes. Most people say "go ahead".)

## Why you called (the hook)

> {hook}

> We're a small team that does the hands-on work so those AI tools can find and trust local businesses like {business}: your website, your Google listing, your reviews and your listings on other sites.

> Have you ever asked ChatGPT, or Google, who the best {pro} in {city} is?

## Try it live (only if they are curious)

> Want to try it with me? Open ChatGPT on your phone and ask: "Who's a good {pro} in {city}?" ... What did it say?

> If they are named: "Nice, then it's about keeping it that way and making sure the details are right." If not: "That's exactly what the 15 minutes is for." AI answers change from day to day, so one answer is a snapshot, not a verdict.

## A quick question (then listen)

> {question}

> Let them talk. Write what they say in the notes. Calls that book meetings are longer, not shorter.

## Book the 15 minutes (ask with two times)

> Here's the easy next step. One of our team does a free 15-minute video call with you. They'll look at how {business} shows up on ChatGPT and Google with you, and what's worth fixing, even if you end up fixing it yourself. No pressure, and nobody will promise you rankings.

> I've got [first open time] or [second open time]. Which works better?

> Great. And who should our team ask for? What's your first name? (Get a real first name, not "the owner". If they won't give one, don't book: log Callback and try again.)

> What's the best email for the video link? ... (Read it back, letter by letter.) And the best number to reach you?

> Let me read it back so we're all set: that's [day] at [time] your time, with you, [first name], and the link goes to [email]. Does that work?

> (Wait for a clear yes. If you hear "maybe" or "I'll try", offer the other time. Only tick "They said yes" and press Submit after a real yes. The booking form also needs why they agreed and how interested they sounded.)

> Can you put it in your calendar now while I'm on the line? If anything comes up, just reply to the email and they'll move it.

## If it's a no

> Two no's means no. "No problem at all. If you ever want to look, everything is on gleydemarketing.com." Thank them and end the call. A friendly no today can be a yes in three months.

## Voicemail (under 20 seconds, only after a few tries)

> Hi {owner}, this is {caller} with Gleyde Marketing. More people now ask AI assistants for {search} in {city}, and we help local businesses show up in those answers. I'd love 15 minutes to show you how. {callback} Thanks!

> (Don't leave your own cell number. A callback to a personal phone is lost the day you stop calling.)

## Never say

- Never promise rankings, page one, or that ChatGPT or Google will recommend them. Never say we work with or for Google or OpenAI. Never pretend to be a customer, to know the owner, or to be calling about their account. Never say you checked, tested or found a problem with their website.
- Never say a price, a plan or a deal. What it costs depends on what they want done, and that's covered on the 15-minute call. Never name the owners: say "our team".
- If anyone asks not to be called again: "Sorry for the interruption, I'll take you off our list right now." Tap Do not call and end the call. No pitch, no "but".

## Lines for each niche

| Niche | {pro} | {customers} | {search} | {hook} | {question} |
|---|---|---|---|---|---|
| dentists | dentist | patients | a dentist taking new patients | When people move here or crack a tooth, more of them now ask ChatGPT or Google's AI "who's a good dentist near me taking new patients?", and the answer usually names just a few offices. | Are you taking new patients right now? Which kind would you want more of: cleanings, implants, Invisalign? |
| chiropractors | chiropractor | patients | a chiropractor | When someone's back goes out, a lot of them now ask an AI "who's a good chiropractor near me?" before they ask a friend, and it names just a few practices. | Where do most of your new patients come from today? |
| med spas | med spa | clients | a med spa for Botox or laser | People shopping for Botox, fillers or laser now ask ChatGPT "what's the best med spa near me?" and read the answer before they read reviews. | Which treatment would you most like to book more of? |
| plumbers | plumber | customers | an emergency plumber | When a pipe bursts, people grab their phone and ask "who's a good plumber near me that can come today?", and more of them now ask an AI, which names just one or two companies. | How do most of your jobs come in today: calls, Google, referrals, Angi? |
| hvac | HVAC company | customers | furnace or AC repair | When the furnace dies in January, people ask "who can fix my furnace today?", and more of them now ask ChatGPT or Google's AI, which names just a couple of companies. | Is it more install jobs or service calls you'd like more of? |
| roofers | roofer | homeowners | a roofer for a roof replacement | After a storm, homeowners ask "who's a reliable roofer near me?", and more of them now ask an AI, which names only a few companies. | Do you mostly do replacements, repairs, or insurance work? |
| electricians | electrician | customers | a licensed electrician | When the power acts up or they need a panel upgrade, people now ask an AI "who's a good licensed electrician near me?", and it names just a few. | Is it more residential or commercial work you'd like more of? |
| landscaping | landscaper | homeowners | a landscaping or lawn company | When spring hits, homeowners ask "who's a good landscaper near me?", and more of them now ask ChatGPT, which names just a few companies. | Is spring already booked up, or is there room for more jobs? |
| contractors | contractor | homeowners | a contractor for a remodel | Before a big remodel, homeowners now ask an AI "who's a trustworthy contractor near me?", and it names just a few companies. | What's your favourite kind of project, the kind you'd want ten more of? |
| painters | painter | homeowners | a house painter | People looking for a painter now ask ChatGPT "who's a good house painter near me?", and it names just a few companies. | Is it mostly interior or exterior work you'd like more of? |
| pest control | pest control company | customers | pest control | When someone finds mice or bed bugs, they want help today, and more of them ask an AI "who's the best pest control near me?", which names just one or two. | Do you do more one-time jobs or ongoing plans? Which would you like more of? |
| cleaning | cleaning company | clients | a house cleaning service | People looking for a cleaner now ask ChatGPT "who's a reliable house cleaning service near me?", and it names just a few companies. | Are you looking for more recurring clients or more one-time deep cleans? |
| auto repair | auto repair shop | customers | an honest mechanic | When the check-engine light comes on, people now ask an AI "where's an honest mechanic near me?", and it names just a few shops. | Do you have open bays most weeks, or are you booked solid? |
| towing | towing company | drivers | a tow truck | When someone's stranded on the side of the road, they ask their phone for a tow, and more of them now ask an AI, which names just one or two companies. | Do most of your calls come from drivers directly, or from motor clubs and police rotations? |
| personal injury lawyers | personal injury lawyer | clients | a car accident lawyer | After a crash, people now ask ChatGPT "who's the best car accident lawyer near me?", and the answer names just a few firms. | What kind of cases would you like more of? |
| veterinarians | vet | pet owners | a vet taking new patients | New pet owners and people who just moved now ask an AI "who's a good vet near me?", and it names just a few clinics. | Are you taking new clients right now? |
| gyms | gym | members | a gym or personal trainer | People looking to get in shape now ask ChatGPT "what's the best gym near me?", and it names just a few places. | When do most of your new members sign up, and how do they find you? |
| hair salons | hair salon | clients | a good hair salon | People looking for a new stylist now ask an AI "what's the best hair salon near me?", and it names just a few salons. | Do your stylists have open chairs during the week? |
| barbers | barbershop | clients | a good barber | Guys new to the area now ask their phone "where's a good barber near me?", and more of them ask an AI, which names just a few shops. | Are your chairs full most days, or is there room for more walk-ins? |
| insurance agents | insurance agent | clients | an insurance agent | When people shop for home or auto insurance, more of them now ask ChatGPT "who's a good local insurance agent?", and it names just a few. | Which lines would you most like to write more of? |
| real estate agents | real estate agent | clients | a real estate agent | Before they sell or buy, people now ask an AI "who's the best real estate agent in this area?", and it names just a few agents. | Are you looking for more listings or more buyers right now? |
| (any other) | business like yours | customers | a business like yours | More customers now ask ChatGPT or Google's AI "who's the best near me?" before they call anyone, and the answer usually names just a few businesses. | How do most new customers find you today? |
