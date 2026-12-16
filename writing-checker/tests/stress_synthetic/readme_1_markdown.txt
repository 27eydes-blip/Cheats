## Installation

Clone the repo and install dependencies:

    git clone https://example.com/tiny-cache.git
    cd tiny-cache
    npm install

**Note:** you need Node 18 or newer. Older versions don't support the `structuredClone` call we use in `src/store.js`.

## Usage

Create a cache with a maximum size and an optional time-to-live in milliseconds. Entries older than the TTL are dropped the next time you read them, not on a timer, so an idle cache uses no CPU. When the cache is full, the least recently used entry is evicted first. Keys can be any string; values can be anything that survives `structuredClone`, which rules out functions and DOM nodes. If you need to store those, wrap them in an object and keep a reference elsewhere. Run `npm test` to execute the test suite; it takes about two seconds and doesn't need a network connection.
