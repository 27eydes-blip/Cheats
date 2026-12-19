// Our own site check of gleydemarketing.com, as the live check ran it on December 18, 2026 (66/100).
// /sample-report shows the newest check of our own client record from the database and falls back
// to this saved copy. Real data: do not edit by hand.
export default {
 "ok": true,
 "input": {
  "name": "Gleyde Marketing",
  "city": "East Lansing",
  "state": "MI",
  "industry": "Marketing agency",
  "url": "gleydemarketing.com",
  "gbpUrl": ""
 },
 "finalUrl": "https://gleydemarketing.com/",
 "checkedAt": "2026-12-19T03:46:00.000Z",
 "pagesChecked": [
  "https://gleydemarketing.com/",
  "https://gleydemarketing.com/sample-report"
 ],
 "score": 66,
 "categories": {
  "crawl": {
   "label": "Crawlability",
   "score": 100,
   "ran": 7,
   "skipped": 1
  },
  "schema": {
   "label": "Structured data",
   "score": 60,
   "ran": 6,
   "skipped": 0
  },
  "content": {
   "label": "Content",
   "score": 45,
   "ran": 7,
   "skipped": 0
  },
  "nap": {
   "label": "Business info consistency",
   "score": 71,
   "ran": 4,
   "skipped": 1
  },
  "trust": {
   "label": "Trust signals",
   "score": 45,
   "ran": 5,
   "skipped": 1
  }
 },
 "potential": {
  "score": 88,
  "fixes": [
   {
    "id": "schema-localbusiness",
    "gain": 6
   },
   {
    "id": "content-answer-first",
    "gain": 4
   },
   {
    "id": "content-service-pages",
    "gain": 4
   },
   {
    "id": "content-service-area",
    "gain": 3
   },
   {
    "id": "trust-profiles",
    "gain": 4
   }
  ]
 },
 "findings": [
  {
   "id": "crawl-https",
   "cat": "crawl",
   "weight": 3,
   "effort": "quick",
   "title": "Secure HTTPS connection",
   "status": "pass",
   "found": "The site loads over HTTPS (gleydemarketing.com).",
   "why": "Browsers flag insecure sites, and search engines prefer secure pages.",
   "fix": "Nothing to fix."
  },
  {
   "id": "crawl-ai-bots",
   "cat": "crawl",
   "weight": 6,
   "effort": "quick",
   "title": "AI crawlers allowed in robots.txt",
   "status": "pass",
   "found": "robots.txt allows all 8 crawlers we check (GPTBot, OAI-SearchBot, ChatGPT-User, PerplexityBot, ClaudeBot, Google-Extended and 2 more).",
   "why": "AI assistants can only describe pages their crawlers are allowed to read.",
   "fix": "Nothing to fix."
  },
  {
   "id": "crawl-firewall",
   "cat": "crawl",
   "weight": 3,
   "effort": "quick",
   "title": "Firewall lets AI crawlers in",
   "status": "pass",
   "found": "Your homepage answered normally when we identified as GPTBot, PerplexityBot, ClaudeBot.",
   "why": "Some hosts and CDNs block AI crawlers at the firewall, separately from robots.txt.",
   "fix": "Nothing to fix."
  },
  {
   "id": "crawl-sitemap",
   "cat": "crawl",
   "weight": 4,
   "effort": "quick",
   "title": "XML sitemap",
   "status": "pass",
   "found": "Found a sitemap at https://gleydemarketing.com/sitemap.xml listing 3 addresses.",
   "why": "A sitemap tells crawlers every page you want found, including ones not linked from your menu.",
   "fix": "Nothing to fix."
  },
  {
   "id": "crawl-indexable",
   "cat": "crawl",
   "weight": 4,
   "effort": "quick",
   "title": "Homepage can be indexed",
   "status": "pass",
   "found": "Your homepage allows indexing (no “noindex” found).",
   "why": "A page has to be indexed before search engines or AI answers can use it.",
   "fix": "Nothing to fix."
  },
  {
   "id": "crawl-mobile",
   "cat": "crawl",
   "weight": 3,
   "effort": "quick",
   "title": "Mobile-friendly setup",
   "status": "pass",
   "found": "The homepage has a proper mobile viewport tag. (This is a basic check, not a full test on a real phone.)",
   "why": "Google indexes the mobile version of your site.",
   "fix": "Nothing to fix."
  },
  {
   "id": "crawl-speed",
   "cat": "crawl",
   "weight": 2,
   "effort": "project",
   "title": "Server response time",
   "status": "pass",
   "found": "Your homepage HTML (68 KB) arrived in 0.15 s from our server. This measures the server, not full page load in a browser.",
   "why": "Slow servers get crawled less often and lose impatient visitors.",
   "fix": "Nothing to fix."
  },
  {
   "id": "crawl-pagespeed",
   "cat": "crawl",
   "weight": 3,
   "effort": "project",
   "title": "Google PageSpeed (mobile)",
   "status": "skip",
   "found": "Google PageSpeed did not return a result (no score returned).",
   "why": "",
   "fix": ""
  },
  {
   "id": "schema-valid",
   "cat": "schema",
   "weight": 3,
   "effort": "quick",
   "title": "Structured data present and readable",
   "status": "pass",
   "found": "Found 1 readable JSON-LD block with these types: Organization, Person, ContactPoint, WebSite, Service, Country and 4 more.",
   "why": "Readable structured data lets machines read your facts without guessing.",
   "fix": "Nothing to fix."
  },
  {
   "id": "schema-localbusiness",
   "cat": "schema",
   "weight": 6,
   "effort": "quick",
   "title": "LocalBusiness markup",
   "status": "fail",
   "found": "No LocalBusiness markup (or a type of it such as Plumber, Dentist or Restaurant) was found on the 2 pages we read. There is Organization markup, which names the company but not where it is or how to reach it.",
   "why": "This is the markup that tells Google and AI tools what kind of business you are, where you are, and how to reach you.",
   "fix": "Add LocalBusiness JSON-LD (use the most specific type) with name, address, telephone, url, opening hours, area served and sameAs links to your profiles."
  },
  {
   "id": "schema-organization",
   "cat": "schema",
   "weight": 2,
   "effort": "quick",
   "title": "Organization markup (logo and profiles)",
   "status": "warn",
   "found": "Organization details are missing sameAs.",
   "why": "sameAs links tell machines which profiles across the web are yours, which builds a consistent picture of your business.",
   "fix": "Add sameAs to your Organization or LocalBusiness markup."
  },
  {
   "id": "schema-faq",
   "cat": "schema",
   "weight": 4,
   "effort": "quick",
   "title": "FAQPage markup",
   "status": "pass",
   "found": "Found FAQPage markup with 5 answered questions.",
   "why": "Question-and-answer markup states your answers in exactly the shape AI assistants use. (Google now shows FAQ rich results only for a few site types, but the markup still helps machines read your answers.)",
   "fix": "Nothing to fix. Add questions as customers ask new ones."
  },
  {
   "id": "schema-service",
   "cat": "schema",
   "weight": 3,
   "effort": "quick",
   "title": "Service markup",
   "status": "pass",
   "found": "Found service markup (AI search visibility for local businesses, Free AI Visibility Check).",
   "why": "Service markup lists exactly what you offer, so assistants can match you to specific requests.",
   "fix": "Nothing to fix."
  },
  {
   "id": "schema-review",
   "cat": "schema",
   "weight": 2,
   "effort": "quick",
   "title": "Review and rating markup",
   "status": "warn",
   "found": "No review or rating markup found.",
   "why": "Marked-up testimonials help machines summarise your reputation (your Google reviews still matter most).",
   "fix": "Mark up genuine customer testimonials with Review markup, with the author’s name and date."
  },
  {
   "id": "content-title",
   "cat": "content",
   "weight": 3,
   "effort": "quick",
   "title": "Page title and description",
   "status": "warn",
   "found": "Title: “AI Visibility for Local Businesses | Gleyde Marketing”. Description: “When AI picks the best, does it say your name? Our team does the hands-on work to help AI assistants find and trust your…”.",
   "why": "A clear title and description tell machines what you do and where, in one line.",
   "fix": "Put your city in the title."
  },
  {
   "id": "content-answer-first",
   "cat": "content",
   "weight": 5,
   "effort": "quick",
   "title": "Answers who, what and where in the first lines",
   "status": "fail",
   "found": "Main heading: “When AI picks the best, does it say your name?”. First paragraph: “More people now ask ChatGPT, Gemini and Google’s AI to recommend a local business. We’re a small team that does the hands-on work so those t…”. It does not say what you do or where.",
   "why": "AI assistants lift short, direct statements. An opening like “We are a licensed plumber serving Tulsa since 2009” is easy to quote; a slogan is not.",
   "fix": "Open the homepage with one plain sentence: who you are, what you do, and where. For example: “Gleyde Marketing is a marketing agency serving East Lansing and nearby towns.”"
  },
  {
   "id": "content-questions",
   "cat": "content",
   "weight": 4,
   "effort": "project",
   "title": "Content that answers real customer questions",
   "status": "pass",
   "found": "Found 6 questions answered across the pages we checked, such as “when ai picks the best, does it say your name?”, “can you guarantee that chatgpt or google will recommend my business?”, “how is this different from seo?”.",
   "why": "People ask assistants full questions. Pages that ask and answer those same questions are the easiest for them to use as a source.",
   "fix": "Nothing to fix. Keep adding questions customers ask on the phone."
  },
  {
   "id": "content-service-pages",
   "cat": "content",
   "weight": 5,
   "effort": "project",
   "title": "A page for each service",
   "status": "fail",
   "found": "Found no individual service pages in your links or sitemap.",
   "why": "One page per service gives assistants a specific source for each kind of job. One page listing everything is rarely quoted for any of them.",
   "fix": "Give each main service its own page: what it is, who it is for, typical price range, how long it takes, the areas you cover, and 3 to 5 questions customers ask about it."
  },
  {
   "id": "content-service-area",
   "cat": "content",
   "weight": 4,
   "effort": "project",
   "title": "Service-area pages",
   "status": "fail",
   "found": "We did not find “East Lansing” anywhere on the pages we checked.",
   "why": "When someone asks for “a roofer in Broken Arrow”, assistants look for pages that clearly connect you to that town.",
   "fix": "Create a page for each town you really serve (start with East Lansing), with local details: neighbourhoods, typical jobs there, travel times, and a review from a customer in that town. Avoid copy-pasted pages with only the town name changed."
  },
  {
   "id": "content-specifics",
   "cat": "content",
   "weight": 4,
   "effort": "quick",
   "title": "Specific details instead of fluff",
   "status": "pass",
   "found": "Found 13 specific details (“$750”, “$500”, “$250”, “$1,500”, “$1,000”) and 1 generic marketing phrase (“top-notch”).",
   "why": "Assistants prefer sources with checkable facts (prices, years, numbers, hours, licence numbers). Phrases like “top-notch service” give them nothing to quote.",
   "fix": "Nothing to fix."
  },
  {
   "id": "content-depth",
   "cat": "content",
   "weight": 3,
   "effort": "project",
   "title": "Enough readable text on the homepage",
   "status": "pass",
   "found": "The homepage has about 1532 words of readable text in its HTML.",
   "why": "Pages with very little text give assistants little to understand or quote. Text that only appears after JavaScript runs is invisible to many AI crawlers.",
   "fix": "Nothing to fix."
  },
  {
   "id": "nap-phone",
   "cat": "nap",
   "weight": 4,
   "effort": "quick",
   "title": "One consistent phone number",
   "status": "warn",
   "found": "Found 2 different phone numbers: (517) 555-0186 on 1 page; (517) 555-0143 on 1 page.",
   "why": "Assistants cross-check your phone number across your site, Google and directories. Mismatches make them less sure the listings are the same business. Several numbers can be fine (separate lines or locations), but tracking numbers and old numbers cause mismatches.",
   "fix": "Choose one main number for the business, show it the same way on every page, and use the same one on Google and directories. Keep call-tracking numbers off the footer and markup."
  },
  {
   "id": "nap-schema-match",
   "cat": "nap",
   "weight": 3,
   "effort": "quick",
   "title": "Markup matches what the page says",
   "status": "skip",
   "found": "Could not run: there is no business markup to compare with the page text.",
   "why": "",
   "fix": ""
  },
  {
   "id": "nap-name",
   "cat": "nap",
   "weight": 3,
   "effort": "quick",
   "title": "Business name used consistently",
   "status": "pass",
   "found": "“Gleyde Marketing” appears in the title, footer.",
   "why": "Assistants match your business across the web by name. Variations (“Joe’s Plumbing” vs “Joe Smith Plumbing Co.”) split your reputation.",
   "fix": "Nothing to fix."
  },
  {
   "id": "nap-address",
   "cat": "nap",
   "weight": 2,
   "effort": "quick",
   "title": "Address or service area stated clearly",
   "status": "pass",
   "found": "No street address shown, but the site states the area you serve.",
   "why": "An address (or for businesses that travel to customers, a clear list of areas served) is how assistants decide you are local to the person asking.",
   "fix": "Fine for businesses that travel to customers. List the specific towns you serve."
  },
  {
   "id": "nap-google",
   "cat": "nap",
   "weight": 3,
   "effort": "quick",
   "title": "Matches your Google Business Profile",
   "status": "warn",
   "found": "We could not find a Google Business Profile for “Gleyde Marketing” in East Lansing.",
   "why": "Google Business Profile is the main source for local answers in Google, AI Overviews and Gemini, and feeds many other tools.",
   "fix": "Claim and verify your Google Business Profile, with the same name, address and phone as your website."
  },
  {
   "id": "trust-reviews",
   "cat": "trust",
   "weight": 4,
   "effort": "project",
   "title": "Google reviews",
   "status": "skip",
   "found": "Could not run automatically: reading Google reviews needs the Google Places API, which is not set up on this server. We will review them with you on the call.",
   "why": "",
   "fix": ""
  },
  {
   "id": "trust-about",
   "cat": "trust",
   "weight": 2,
   "effort": "quick",
   "title": "About page",
   "status": "fail",
   "found": "We found no About page.",
   "why": "An About page answers “who is behind this business?”, which helps people and machines judge whether you are real and established.",
   "fix": "Add an About page: the owner’s name and photo, the year you started, licences, the areas you serve, and what makes you different, with specifics."
  },
  {
   "id": "trust-team",
   "cat": "trust",
   "weight": 2,
   "effort": "quick",
   "title": "Real people named",
   "status": "pass",
   "found": "Found Person markup naming the people behind the business.",
   "why": "Named people (owner, technicians, doctors) are evidence of a real, accountable business, the kind of experience signal Google’s quality guidelines describe.",
   "fix": "Nothing to fix."
  },
  {
   "id": "trust-licenses",
   "cat": "trust",
   "weight": 2,
   "effort": "quick",
   "title": "Licences, insurance and certifications",
   "status": "pass",
   "found": "The site mentions: licensed, insured.",
   "why": "Licences and insurance are what customers check before hiring, and stating them (with numbers) is verifiable proof assistants can repeat.",
   "fix": "Nothing to fix. Include licence numbers where your trade has them."
  },
  {
   "id": "trust-contact",
   "cat": "trust",
   "weight": 2,
   "effort": "quick",
   "title": "Easy to contact",
   "status": "warn",
   "found": "Found a phone number, an email link, a form on the 2 pages we read. Missing: tap-to-call (tel:) links.",
   "why": "If people (and assistants) cannot quickly find how to reach you, the recommendation goes to someone they can reach.",
   "fix": "Add tap-to-call (tel:) links."
  },
  {
   "id": "trust-profiles",
   "cat": "trust",
   "weight": 3,
   "effort": "project",
   "title": "Links to your profiles across the web",
   "status": "fail",
   "found": "Your site links to none of your profiles on Google, Facebook, Yelp, BBB or industry directories.",
   "why": "AI tools build their picture of a business from many trusted sites. Linking your official profiles (and keeping them identical) helps them connect the dots.",
   "fix": "Link your Google Business Profile and main directory profiles from the footer, and list them in your markup’s sameAs."
  }
 ]
};
