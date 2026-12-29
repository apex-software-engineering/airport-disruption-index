# Privacy

This note describes what the Airport Disruption Index website at https://airports.apexsofteng.com
and its public API record about visits. The index is operated by Apex Software Engineering LLC
("we").

Effective date: 2026-12-28.

## No accounts

The site has no accounts, no forms and no paid features. We do not ask for your name, email address
or any other personal details.

## Visitor analytics

We count visits with PostHog, a service that stores the events on servers in the United States. When
analytics is switched off, nothing new is sent or stored, but a cookie set earlier stays until it
expires or you clear this site's data.

From the website we send:

- each page you open on this site, without anything after a `?` or `#` in its address;
- the first time this browser opens the index chart, the methodology or the API documentation;
- clicks on links to the API and on our contact email address.

Each of these events also carries the time, a random visitor ID, a random session ID and how you
reached the site:

- the domain of the site that linked you here, but not the address of the page;
- the campaign tags in the link you followed (`utm_source`, `utm_medium`, `utm_campaign`,
  `utm_content`, `utm_term`), if it has any. Whoever made the link chose these words, and we send
  them as they are, except that we drop a tag with anything but letters, digits, `.`, `_` and `-`.

We do not connect the IDs to a name or build a profile of you. We do not record your screen,
anything you type on this site, or your other clicks.

PostHog's script keeps the visitor ID in a cookie and in this browser's storage to recognize a
repeat visit. It also keeps the address of the page you arrived on and of the page that linked you
there, with any Facebook click ID in the first and any search words in the second. Like any cookie,
the visitor ID cookie is sent back to our own site with each request, and it can carry these too. We
do not send those full addresses, click IDs or search words to PostHog. Clearing this site's data in
your browser deletes all of it. If you block some or all of this storage, the site still works, but
a repeat visit may be counted as a new visitor.

From the public API we record a small sample of successful requests: only which endpoint was called
and when. Every caller shares one ID, so these events say nothing about who called.

Your browser connects to PostHog directly, so PostHog's servers see your IP address and browser
version, as any website does. Our events tell PostHog to record a blank address (`0.0.0.0`) in place
of yours and not to look up your location. API events come from our server, not from you.

We use no other visitor analytics service.

## Hosting logs

The site and API run on Vercel, which may keep request logs, including IP addresses, to operate the
service. Those logs are separate from the analytics above.

## Contact

Questions about this note:
[apexsoftwareengineeringllc@gmail.com](mailto:apexsoftwareengineeringllc@gmail.com), or see the
[contact page](https://airports.apexsofteng.com/contact).
