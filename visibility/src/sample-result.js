// Made by scripts/sample-report.mjs: do not edit by hand. Run that script again instead.
// The report at /sample-report. The business is MADE UP; the real audit engine read a fake website.
export default {
 "ok": true,
 "input": {
  "name": "Brightwater Heating & Cooling",
  "city": "Lansing",
  "state": "MI",
  "industry": "HVAC",
  "url": "brightwaterhvac.example.com",
  "gbpUrl": ""
 },
 "finalUrl": "https://brightwaterhvac.example.com/",
 "checkedAt": "2026-12-15T15:00:00.000Z",
 "pagesChecked": [
  "https://brightwaterhvac.example.com/",
  "https://brightwaterhvac.example.com/contact/",
  "https://brightwaterhvac.example.com/about/",
  "https://brightwaterhvac.example.com/services/",
  "https://brightwaterhvac.example.com/services/furnace-repair/",
  "https://brightwaterhvac.example.com/services/ac-installation/"
 ],
 "score": 58,
 "categories": {
  "crawl": {
   "label": "Crawlability",
   "score": 79,
   "ran": 8,
   "skipped": 0
  },
  "schema": {
   "label": "Structured data",
   "score": 58,
   "ran": 6,
   "skipped": 0
  },
  "content": {
   "label": "Content",
   "score": 21,
   "ran": 7,
   "skipped": 0
  },
  "nap": {
   "label": "Business info consistency",
   "score": 60,
   "ran": 5,
   "skipped": 0
  },
  "trust": {
   "label": "Trust signals",
   "score": 83,
   "ran": 6,
   "skipped": 0
  }
 },
 "potential": {
  "score": 75,
  "fixes": [
   {
    "id": "content-answer-first",
    "gain": 5
   },
   {
    "id": "content-questions",
    "gain": 4
   },
   {
    "id": "content-specifics",
    "gain": 4
   },
   {
    "id": "crawl-pagespeed",
    "gain": 3
   },
   {
    "id": "content-depth",
    "gain": 3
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
   "found": "The site loads over HTTPS (brightwaterhvac.example.com).",
   "why": "Browsers flag insecure sites, and search engines prefer secure pages.",
   "fix": "Nothing to fix."
  },
  {
   "id": "crawl-ai-bots",
   "cat": "crawl",
   "weight": 6,
   "effort": "quick",
   "title": "AI crawlers allowed in robots.txt",
   "status": "warn",
   "found": "robots.txt blocks GPTBot from your whole site.",
   "why": "GPTBot: OpenAI’s crawler for training its models. Blocking training crawlers is a legitimate business choice, but it can mean these tools know less about you.",
   "fix": "If you want to be described by these assistants, remove the “Disallow: /” rule for GPTBot."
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
   "found": "Found a sitemap at https://brightwaterhvac.example.com/sitemap.xml listing 6 addresses.",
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
   "found": "Your homepage HTML (2 KB) arrived in 0.50 s from our server. This measures the server, not full page load in a browser.",
   "why": "Slow servers get crawled less often and lose impatient visitors.",
   "fix": "Nothing to fix."
  },
  {
   "id": "crawl-pagespeed",
   "cat": "crawl",
   "weight": 3,
   "effort": "project",
   "title": "Google PageSpeed (mobile)",
   "status": "fail",
   "found": "Google PageSpeed mobile performance score: 46/100, largest content shown after 5.2 s.",
   "why": "Google uses page experience as a ranking signal, and slow mobile pages lose visitors.",
   "fix": "Compress and resize images, remove unused plugins and scripts, enable caching and a CDN."
  },
  {
   "id": "schema-valid",
   "cat": "schema",
   "weight": 3,
   "effort": "quick",
   "title": "Structured data present and readable",
   "status": "pass",
   "found": "Found 6 readable JSON-LD blocks with these types: LocalBusiness.",
   "why": "Readable structured data lets machines read your facts without guessing.",
   "fix": "Nothing to fix."
  },
  {
   "id": "schema-localbusiness",
   "cat": "schema",
   "weight": 6,
   "effort": "quick",
   "title": "LocalBusiness markup",
   "status": "warn",
   "found": "Found LocalBusiness markup, but it is missing address or areaServed.",
   "why": "Incomplete markup leaves machines guessing about the facts that matter most for local searches.",
   "fix": "Add address or areaServed, and ideally openingHoursSpecification, image, sameAs, geo, priceRange."
  },
  {
   "id": "schema-organization",
   "cat": "schema",
   "weight": 2,
   "effort": "quick",
   "title": "Organization markup (logo and profiles)",
   "status": "warn",
   "found": "Organization details are missing logo, sameAs.",
   "why": "sameAs links tell machines which profiles across the web are yours, which builds a consistent picture of your business.",
   "fix": "Add logo, sameAs to your Organization or LocalBusiness markup."
  },
  {
   "id": "schema-faq",
   "cat": "schema",
   "weight": 4,
   "effort": "quick",
   "title": "FAQPage markup",
   "status": "warn",
   "found": "No FAQPage markup found.",
   "why": "Customers ask assistants questions (“how much does a water heater cost in Tulsa?”). A visible FAQ with matching markup gives them your answer to quote.",
   "fix": "Write 8 to 15 real customer questions with short, specific answers on a visible FAQ page, then add FAQPage JSON-LD that matches it word for word."
  },
  {
   "id": "schema-service",
   "cat": "schema",
   "weight": 3,
   "effort": "quick",
   "title": "Service markup",
   "status": "warn",
   "found": "No Service markup found.",
   "why": "When someone asks for a specific job (“emergency drain cleaning”), markup naming that service makes the match explicit.",
   "fix": "Add Service JSON-LD on each service page with name, serviceType, provider (your business) and areaServed."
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
   "found": "Title: “Home | Brightwater Heating & Cooling”. Description: “Brightwater Heating & Cooling. Quality heating and cooling services.”.",
   "why": "A clear title and description tell machines what you do and where, in one line.",
   "fix": "Put what you do and your city in the title."
  },
  {
   "id": "content-answer-first",
   "cat": "content",
   "weight": 5,
   "effort": "quick",
   "title": "Answers who, what and where in the first lines",
   "status": "fail",
   "found": "Main heading: “Welcome to Brightwater”. First paragraph: “Your comfort is our number one priority. We offer top quality heating and cooling services at great prices.”. It does not say what you do or where.",
   "why": "AI assistants lift short, direct statements. An opening like “We are a licensed plumber serving Tulsa since 2009” is easy to quote; a slogan is not.",
   "fix": "Open the homepage with one plain sentence: who you are, what you do, and where. For example: “Brightwater Heating & Cooling is an HVAC company serving Lansing and nearby towns.”"
  },
  {
   "id": "content-questions",
   "cat": "content",
   "weight": 4,
   "effort": "project",
   "title": "Content that answers real customer questions",
   "status": "fail",
   "found": "Found no question-and-answer content on the pages we checked.",
   "why": "People ask assistants full questions. Pages that ask and answer those same questions are the easiest for them to use as a source.",
   "fix": "Write down the 10 questions customers ask most on the phone (price ranges, timing, areas, guarantees) and answer each in 2 to 4 sentences on a FAQ page."
  },
  {
   "id": "content-service-pages",
   "cat": "content",
   "weight": 5,
   "effort": "project",
   "title": "A page for each service",
   "status": "warn",
   "found": "Found only 2 pages that look like a service page (/services/furnace-repair/, /services/ac-installation/). Estimated from your links and sitemap.",
   "why": "One page per service gives assistants a specific source for each kind of job. One page listing everything is rarely quoted for any of them.",
   "fix": "Give each main service its own page: what it is, who it is for, typical price range, how long it takes, the areas you cover, and 3 to 5 questions customers ask about it."
  },
  {
   "id": "content-service-area",
   "cat": "content",
   "weight": 4,
   "effort": "project",
   "title": "Service-area pages",
   "status": "warn",
   "found": "Your site mentions Lansing, but we found no dedicated service-area pages.",
   "why": "When someone asks for “a roofer in Broken Arrow”, assistants look for pages that clearly connect you to that town.",
   "fix": "Create a page for each town you really serve (start with Lansing), with local details: neighbourhoods, typical jobs there, travel times, and a review from a customer in that town. Avoid copy-pasted pages with only the town name changed."
  },
  {
   "id": "content-specifics",
   "cat": "content",
   "weight": 4,
   "effort": "quick",
   "title": "Specific details instead of fluff",
   "status": "fail",
   "found": "Found 0 specific details and 0 generic marketing phrases.",
   "why": "Assistants prefer sources with checkable facts (prices, years, numbers, hours, licence numbers). Phrases like “top-notch service” give them nothing to quote.",
   "fix": "Replace generic claims with facts: year founded, number of jobs done, price ranges, response times, warranty length, licence numbers, hours."
  },
  {
   "id": "content-depth",
   "cat": "content",
   "weight": 3,
   "effort": "project",
   "title": "Enough readable text on the homepage",
   "status": "fail",
   "found": "The homepage has only about 134 words of readable text in its HTML. If your page looks fuller in a browser, the text is probably loaded by JavaScript.",
   "why": "Pages with very little text give assistants little to understand or quote. Text that only appears after JavaScript runs is invisible to many AI crawlers.",
   "fix": "Make sure the main text is in the HTML the server sends (most builders have a server-rendering or SEO setting), then expand it to 400+ useful words."
  },
  {
   "id": "nap-phone",
   "cat": "nap",
   "weight": 4,
   "effort": "quick",
   "title": "One consistent phone number",
   "status": "pass",
   "found": "One phone number used across the site: (517) 555-0186 on 6 pages.",
   "why": "Assistants cross-check your phone number across your site, Google and directories. Mismatches make them less sure the listings are the same business.",
   "fix": "Nothing to fix. Use this exact number on Google and every directory."
  },
  {
   "id": "nap-schema-match",
   "cat": "nap",
   "weight": 3,
   "effort": "quick",
   "title": "Markup matches what the page says",
   "status": "fail",
   "found": "Mismatch: the markup phone (517) 555-0143 does not appear in the page text (the pages show (517) 555-0186).",
   "why": "When your markup and your visible page disagree, machines cannot tell which is right and may trust neither.",
   "fix": "Update the markup (or the page) so the name, address and phone are identical, character for character."
  },
  {
   "id": "nap-name",
   "cat": "nap",
   "weight": 3,
   "effort": "quick",
   "title": "Business name used consistently",
   "status": "pass",
   "found": "“Brightwater Heating & Cooling” appears in the title, footer, markup.",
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
   "status": "fail",
   "found": "Your Google listing “Brightwater Heating & Cooling” does not fully match your site: Google lists (517) 555-0186, your markup says (517) 555-0143.",
   "why": "Google Business Profile feeds Google Maps, AI Overviews and Gemini, and other assistants cross-check it. It should match your site exactly.",
   "fix": "Make the name, address, phone and website identical on Google and your site."
  },
  {
   "id": "trust-reviews",
   "cat": "trust",
   "weight": 4,
   "effort": "project",
   "title": "Google reviews",
   "status": "pass",
   "found": "Google shows 4.7 stars from 64 reviews.",
   "why": "Review count and rating are among the strongest signals for which local businesses get recommended, by people and by AI tools.",
   "fix": "Keep a steady flow: ask every happy customer, and reply to every review."
  },
  {
   "id": "trust-about",
   "cat": "trust",
   "weight": 2,
   "effort": "quick",
   "title": "About page",
   "status": "pass",
   "found": "Found an About page (/about/).",
   "why": "An About page answers “who is behind this business?”, which helps people and machines judge whether you are real and established.",
   "fix": "Nothing to fix. Make sure it says when you started, who runs it, and where."
  },
  {
   "id": "trust-team",
   "cat": "trust",
   "weight": 2,
   "effort": "quick",
   "title": "Real people named",
   "status": "warn",
   "found": "The site mentions the owner or team, but has no team page or Person markup.",
   "why": "Named people (owner, technicians, doctors) are evidence of a real, accountable business, the kind of experience signal Google’s quality guidelines describe.",
   "fix": "Add a short team section or page: names, roles, photos, years of experience and certifications."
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
   "status": "pass",
   "found": "Found a phone number, tap-to-call links, a form, a contact or booking page.",
   "why": "If people (and assistants) cannot quickly find how to reach you, the recommendation goes to someone they can reach.",
   "fix": "Nothing to fix."
  },
  {
   "id": "trust-profiles",
   "cat": "trust",
   "weight": 3,
   "effort": "project",
   "title": "Links to your profiles across the web",
   "status": "warn",
   "found": "Your site links only to Facebook.",
   "why": "AI tools build their picture of a business from many trusted sites. Linking your official profiles (and keeping them identical) helps them connect the dots.",
   "fix": "Link your Google Business Profile and main directory profiles (for your industry) from the footer, and add them to your markup’s sameAs list."
  }
 ]
};
