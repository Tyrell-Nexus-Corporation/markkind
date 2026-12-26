# Markkind privacy

This disclosure describes the 0.1.0 developer preview. No store listing is live.

## Documents stay in your browser

Markkind processes Markdown, code, formulas, diagrams, maps, and meshes locally. It has no account system, analytics, advertising, crash-report upload, remote renderer, or AI document-processing service. Markkind does not send document contents to Tyrell Nexus Corporation.

A raw web document is read from the tab you authorize. That tab may already be signed in. Markkind does not copy its cookies or credentials into resource requests. Opening or reloading the original website remains subject to that website's privacy practices.

Local URL reads require the browser's file-access switch. **Open file** reads only the selected UTF-8 file snapshot. Closing the document clears its source and resource authority in the running reader. Browser and operating-system memory management are outside this disclosure's retention guarantee.

## Requests you choose

Referenced images start blocked. Approving an exact PNG can request browser host permission and then fetch that URL. The server sees the requested URL, including any query parameters, your network address, and ordinary request metadata. Requests omit cookies, authorization credentials, and referrers, and redirects are rejected. An anonymous request is not an invisible request. Current source builds require HTTPS for remote PNGs. HTTP images stay blocked, including relative images on HTTP pages. The older `v0.1.0-rc.1` preview can still send unencrypted HTTP image requests.

Confirming an external document link opens the chosen URL in a normal browser tab. That website can receive ordinary browser credentials and network metadata according to your browser settings. Markkind does not load remote executable code, basemaps, fonts, diagram plugins, or datasets on a document's behalf.

## Optional site access

One-site and all-sites preview rules are off by default. All-sites access covers every HTTP and HTTPS site, including signed-in sites. It changes what the toolbar action does, but Markkind still requires your action on each web document. It never authorizes document images.

Turning off all-sites preview removes its broad host grant. Removing a single site rule removes the rule, not browser access shared with approved resources. You can revoke browser permissions in extension settings. **Revoke all resources** clears the current document's resource approvals and image bytes. Previously contacted servers may retain their own request logs.

## Local storage

The extension stores appearance preferences and explicitly chosen web-preview rules in browser-local extension storage. It does not store document contents, source URLs, image approvals, or reading history there. Site rules necessarily contain the origins you select. Settings do not sync through Markkind. Uninstalling removes extension storage under the browser's normal behavior.

## Support

If you contact TNC or submit a bug report, the information you choose to include goes to the selected contact or hosting service. Use synthetic examples and do not attach confidential documents. See [security reporting](SECURITY.md) for suspected vulnerabilities.

Markkind is published by Tyrell Nexus Corporation. General contact is available through [TNC's contact section](https://tyrellnexus.com/#contact). Store-specific privacy declarations and any required compliance statements need publisher review before submission; this document is not a legal attestation.
