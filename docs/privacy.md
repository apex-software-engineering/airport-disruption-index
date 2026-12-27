# Privacy

This note describes what the Airport Disruption Index website at https://airports.apexsofteng.com
and its public API collect about visitors. The index is operated by Apex Software Engineering LLC
("we").

Effective date: 2026-12-27.

## What we do not collect

The site has no accounts, no sign-up form and no paid features. We do not ask for a name, email
address or other personal details to use the site or the API. Event properties we send do not
include names, emails, account or device identifiers, precise location, free text you type, or
search text. We do not call PostHog `identify`, and we do not create person profiles for anonymous
visitors.

## Visitor analytics

When the operator has configured analytics, the site sends a small set of events to PostHog on
PostHog's US cloud. Analytics stays off, and the site and API keep working, when the PostHog project
key or host is not set.

PostHog's default browser persistence stores an anonymous identifier in this browser (local storage
and a cookie) so repeat visits from the same browser can be counted. That identifier is not tied to
a name or an account.

We send:

- a page view for each page you open, including the page path;
- visitor source: the referring page with its query string removed, and standard campaign tags
  (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`) when they are present;
- the first use of the main feature in this browser (the index chart, the methodology, or the API
  documentation);
- clicks that show interest in the public API, and views or clicks of the contact page or the
  published contact address (the address itself is not sent);
- a sample of successful requests to the public `/api/v1/` endpoints, sent from the server. Those
  server events keep a browser anonymous identifier when the request sends one; otherwise they share
  one aggregate identifier for API clients. They carry no IP address, and they are limited so
  routine API traffic does not flood the analytics quota. Cron jobs that collect and settle the
  index are not recorded as visitor events.

Autocapture, session recording, surveys and heatmaps are turned off. We do not use Google Analytics
or any other visitor-analytics service. Google Search Console, if used for search indexing, is
unchanged and does not add a tracking script to the pages.

PostHog receives each analytics request as a network request, which includes an IP address, as any
web request does. We do not put IP addresses in the event properties we set.

## Hosting logs

The site and API run on Vercel. Like any host, Vercel may keep request logs needed to operate the
service. That is separate from the analytics events above.

## Contact

Questions about this note:
[apexsoftwareengineeringllc@gmail.com](mailto:apexsoftwareengineeringllc@gmail.com), or see the
[contact page](https://airports.apexsofteng.com/contact).
