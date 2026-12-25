<a href="https://saano-io.pages.dev/"><img src="https://raw.githubusercontent.com/saano-io/saano-io/main/hero.svg" alt="Evidence to root cause" width="100%"></a>

# SAANO · 235 telecom tools, all open to try in your browser

<p>
  <a href="https://saano-io.pages.dev/tools/"><img src="https://img.shields.io/badge/Open%20the%20tools-live-F5A623?style=for-the-badge&labelColor=0B1426" alt="Open the tools"></a>
  <a href="https://github.com/saano-io/telco-portfolio/stargazers"><img src="https://img.shields.io/github/stars/saano-io/telco-portfolio?style=for-the-badge&logo=github&label=Stars&color=4FC3F7&labelColor=0B1426" alt="Stars"></a>
  <img src="https://img.shields.io/badge/Runs%20in-your%20browser-3DDC97?style=for-the-badge&labelColor=0B1426" alt="Runs in your browser">
  <img src="https://img.shields.io/badge/Uploads-none-3DDC97?style=for-the-badge&labelColor=0B1426" alt="No uploads">
</p>

**SAANO** (SAANO AI NETWORKS LTD, Kigali, Rwanda) builds **Isaano**, an evidence-locked root-cause engine, and these tools. Founder: [Frutos Kamanzi](https://www.linkedin.com/in/frutos-kamanzi), 18+ years in Rwanda's mobile networks (MTN, Tigo, Ericsson, Airtel, ZTE). Field answers: [VoLTE, EPS fallback, 5G registration, 3G switch-off](https://saano-io.pages.dev/answers/).

Each tool opens on a worked example, so you see the answer before you bring a file. Then add your own export: it is read in your browser and never uploaded.

**How to use:** open a tool → read the worked example → load your own file. Each telecom tool takes your own files three times. After that, and for the checks further down, ask for a 3-day trial code ([on WhatsApp](https://wa.me/250788312423?text=Muraho%20Frutos.%20Please%20send%20me%20a%203-day%20trial%20code.)). All the tools open on the site cost RWF 300,000 a month per organisation, USD 200 outside Rwanda, cancel any month.

<a href="https://saano-io.pages.dev/tools/"><img src="https://raw.githubusercontent.com/saano-io/saano-io/main/domains.svg" alt="235 telecom tools in 30 families" width="100%"></a>

## The 235 telecom tools

[Core network](#core-network) 19 · [VoLTE and VoNR](#volte-and-vonr) 10 · [Charging and billing](#charging-and-billing) 5 · [Messaging](#messaging) 9 · [USSD and mobile money](#ussd-and-mobile-money) 3 · [SIM and subscriber life](#sim-and-subscriber-life) 9 · [Call record analysis](#call-record-analysis) 10 · [Compliance and regulation](#compliance-and-regulation) 18 · [Network audit](#network-audit) 10 · [Network security](#network-security) 12 · [Radio planning](#radio-planning) 8 · [Radio performance](#radio-performance) 10 · [Network configuration](#network-configuration) 6 · [Radio capacity sharing](#radio-capacity-sharing) 6 · [Alarms and faults](#alarms-and-faults) 6 · [Operations and sites](#operations-and-sites) 6 · [Daily patrol](#daily-patrol) 10 · [Paging](#paging) 6 · [Overload and priority](#overload-and-priority) 6 · [Core integration](#core-integration) 10 · [Prepaid voice and CAMEL](#prepaid-voice-and-camel) 5 · [Value added services](#value-added-services) 5 · [Telco cloud](#telco-cloud) 6 · [Network automation](#network-automation) 6 · [Peak season](#peak-season) 6 · [Restore and changeover](#restore-and-changeover) 3 · [Executive desk](#executive-desk) 6 · [Management view](#management-view) 7 · [Value briefs](#value-briefs) 2 · [Quick checks](#quick-checks) 10

### Core network

Signalling, sessions, security and capacity of the packet and circuit core.

| Tool | What it does |
|---|---|
| [Cause Decoder](https://saano-io.pages.dev/tools/cause-decoder/) | Ranks a day of call and session failures by cause, says what each code means in the standard and where to look first. |
| [Call Flow Ladder](https://saano-io.pages.dev/tools/call-flow-ladder/) | Finds the first message that was refused or never answered in a packet capture, and draws the exchange around it node by node. |
| [Core KPI Dashboard](https://saano-io.pages.dev/tools/core-kpi-dashboard/) | Works out the success rate of every core procedure on every function from your counter exports, and puts the function that fell furthest below its own past at the top. |
| [NF Health](https://saano-io.pages.dev/tools/nf-health/) | Scores every network function on seven vital signs, from discovery failures and HTTP/2 errors to memory and licence use, and gives the time left before a limit is reached. |
| [Signalling Monitor](https://saano-io.pages.dev/tools/signalling-monitor/) | Shows which signalling partner is failing over SS7, Diameter or SEPP, whether the cause is lost answers, error answers or a link that keeps dropping, and in which 15 minutes. |
| [Roaming Check](https://saano-io.pages.dev/tools/roaming-check/) | Compares each roaming partner's IR.21 with your realm routing and firewall list, and ties every drop in roaming success to the field that no longer matches. |
| [IMS Voice Check](https://saano-io.pages.dev/tools/ims-voice-check/) | Joins every failed voice call with its bearer record and its cell, and says whether radio, packet core, IMS or fallback lost it. |
| [CS Route Analyser](https://saano-io.pages.dev/tools/cs-route-analyser/) | Sets the blocking measured on each voice route against what Erlang B gives for its circuits, so that a route short of circuits is told apart from one with a fault. |
| [Subscriber Profile Audit](https://saano-io.pages.dev/tools/subscriber-profile-audit/) | Compares every subscriber profile with the rule of its tariff plan and groups the differences by fault, so that one wrong provisioning flow becomes one list to correct. |
| [Charging Check](https://saano-io.pages.dev/tools/charging-check/) | Finds the data sessions that used the network and were never charged, with the result code, the charging node and the hour behind each one. |
| [Signalling Security Audit](https://saano-io.pages.dev/tools/signalling-security-audit/) | Tests your signalling firewall against your own baseline for SS7, Diameter and GTP, and shows which messages from outside got through each gap. |
| [Cloud Platform Watch](https://saano-io.pages.dev/tools/cloud-platform-watch/) | Takes each dip in a network function's KPI and checks what the hosts under its pods were doing just before, so the ticket goes to the platform team or to the vendor of the function. |
| [Root Alarm Finder](https://saano-io.pages.dev/tools/root-alarm-finder/) | Groups an alarm flood into storms and names the one shared router, host or route behind each, with the alarm that came first and every alarm that followed from it. |
| [Core Config Compare](https://saano-io.pages.dev/tools/core-config-compare/) | Compares the configuration of two nodes that must be able to replace each other, and lists what would be missing on the day one of them fails. |
| [Counter and Alarm Lookup](https://saano-io.pages.dev/tools/counter-and-alarm-lookup/) | Answers what a counter counts or what clears an alarm with the exact passage from your own vendor documents, for the release each node runs. |
| [MOP Builder](https://saano-io.pages.dev/tools/mop-builder/) | Turns a change request and the vendor's own procedure into a step list, one node at a time with a check after each, and lists what the documents leave open. |
| [RCA Pack](https://saano-io.pages.dev/tools/rca-pack/) | Puts the ticket, alarms, counters, traces and change record of one incident on a single UTC timeline, finds the first deviation, and tests whether a change caused it. |
| [Lab Rehearsal](https://saano-io.pages.dev/tools/lab-rehearsal/) | Checks in a lab, before the change window, that a fix cures the fault seen in your incident capture, how fast service returns, and that the rollback works. |
| [Daily Core Report](https://saano-io.pages.dev/tools/daily-core-report/) | Turns the last 24 hours of core counters, alarms and configuration into one morning page: what got worse, what was changed without a record, and what fills up first. |

### VoLTE and VoNR

Getting VoLTE and VoNR launched, and proving each call works.

| Tool | What it does |
|---|---|
| [Voice Doc Copilot](https://saano-io.pages.dev/tools/voice-doc-copilot/) | Finds the passage that answers a voice question in the documents you load, and shows its document, section and release. If no document covers your release, it says so. |
| [Launch Gate](https://saano-io.pages.dev/tools/launch-gate/) | Decides go or no-go for a voice launch by checking each agreed line against its own evidence: test calls, configuration, PM, charging records and test reports. |
| [Device Readiness Map](https://saano-io.pages.dev/tools/device-readiness-map/) | Counts, for each handset model, how many users really use LTE, VoLTE, 5G SA and VoNR, names the models that need a fix, and forecasts the share of voice users on VoNR. |
| [Config Auditor](https://saano-io.pages.dev/tools/config-auditor/) | Compares the voice settings live on your radio, core and SBC nodes with the profile your team agreed, and ranks every mismatch by the calls that pass through it. |
| [KPI Book and Watch](https://saano-io.pages.dev/tools/kpi-book-and-watch/) | Keeps one agreed formula for each voice KPI, computes it for every cluster and day, and flags a KPI that moved away from its own last seven days. |
| [Call-Flow Tracer](https://saano-io.pages.dev/tools/call-flow-tracer/) | Joins captures from several interfaces into one call ladder on one clock, and marks the first message that failed and the node that sent it. |
| [Automated RCA](https://saano-io.pages.dev/tools/automated-rca/) | Puts alarms, changes, PM, traces and tickets of one incident on one time line, finds the first thing that went wrong, and tests whether the change before it was the cause. |
| [Change Guard](https://saano-io.pages.dev/tools/change-guard/) | Prepares a network change from its request, the release document and a snapshot, then checks the voice KPIs after 30 minutes, 24 hours and 7 days, next door as well. |
| [Proof Lab](https://saano-io.pages.dev/tools/proof-lab/) | Judges a lab rehearsal of a fix. It compares the fault you rebuilt in the lab with the one seen in production, then measures how fast registrations came back after the fix. |
| [Capacity and Business Case](https://saano-io.pages.dev/tools/capacity-and-business-case/) | Shows when each part of the voice network runs out of licensed capacity, by which date to order more, and what the order costs and protects. |

### Charging and billing

From the record a node writes to the money on the bill.

| Tool | What it does |
|---|---|
| [CDR Chain Integrity](https://saano-io.pages.dev/tools/cdr-chain-integrity/) | Finds call and data records that left the charging node and never reached billing: missing files, gaps in the numbering, files taken twice and records dropped on the way. |
| [Partial Record Stitcher](https://saano-io.pages.dev/tools/partial-record-stitcher/) | Joins the partial records of each data session or long call back into one, shows the parts that are missing, and sets the true volume beside what billing received. |
| [Tariff Clock Guard](https://saano-io.pages.dev/tools/tariff-clock-guard/) | Finds calls and sessions rated in the wrong tariff band because a node's clock was off at the switch time, and adds up what was charged too much and too little. |
| [Quota Storm Planner](https://saano-io.pages.dev/tools/quota-storm-planner/) | Works out how many credit requests a second your online charging system must answer for a given quota size, and how high the wave is when all sessions renew together after an outage. |
| [Rating Group Triangulator](https://saano-io.pages.dev/tools/rating-group-triangulator/) | Compares the rating groups in your policy rules, your charging system and your data records, and finds traffic that has no price or lands in the default group by mistake. |

### Messaging

Delivery, cost, bypass and public warning.

| Tool | What it does |
|---|---|
| [Delivery Timer Collision](https://saano-io.pages.dev/tools/delivery-timer-collision/) | Lays the waiting timers of every SMS hop on one time line and shows where the SMSC stops listening while the message can still reach the phone. |
| [Cause Code Translator](https://saano-io.pages.dev/tools/cause-code-translator/) | Turns the failure codes of four SMS layers into plain words, says whether a retry can help and who has to act, and ranks the causes by messages lost. |
| [SMS Firewall Gate Check](https://saano-io.pages.dev/tools/sms-firewall-gate-check/) | Reads the test log of a signalling firewall and shows, category by category, what was stopped, what leaked and which good messages were blocked by mistake. |
| [Charging Outage Leak Meter](https://saano-io.pages.dev/tools/charging-outage-leak-meter/) | Works out how many SMS went out unbilled, or were refused, while online charging was down, from the outage times and your traffic curve. |
| [Grey Route Detector](https://saano-io.pages.dev/tools/grey-route-detector/) | Finds senders who push business SMS over the person to person route, by five habits people do not have, and prices the termination revenue that was missed. |
| [Public Warning Readiness](https://saano-io.pages.dev/tools/public-warning-readiness/) | Shows what part of the population a cell broadcast warning would reach today, why the rest would miss it, and which warning texts are not ready. |
| [Local Language SMS Cost](https://saano-io.pages.dev/tools/local-language-sms-cost/) | Counts how many SMS parts a text in Kinyarwanda, Kiswahili, French or another language really costs, names the characters that double the price and writes a plain version. |
| [SMS USSD KPI Coverage](https://saano-io.pages.dev/tools/sms-ussd-kpi-coverage/) | Tells you which SMS and USSD quality parameters your own test file or node totals can feed, works those out, and names the column you lack for each of the others. |
| [Festive Peak Storm Planner](https://saano-io.pages.dev/tools/festive-peak-storm-planner/) | Runs a peak night through your SMSC minute by minute: how large the backlog gets, how long a greeting waits, what throughput you need and what spreading the campaigns would save. |

### USSD and mobile money

Codes, PIN safety and what happens to USSD when 2G and 3G go.

| Tool | What it does |
|---|---|
| [Mobile Money PIN Path](https://saano-io.pages.dev/tools/mobile-money-pin-path/) | Follows a mobile money PIN from the phone to the wallet, shows every link and log where it can be read in clear, and searches a gateway log sample for PIN-like values. |
| [USSD Code Route Auditor](https://saano-io.pages.dev/tools/ussd-code-route-auditor/) | Sends every USSD code of your register through the gateway's route table and finds codes that end at the wrong application, at a dead link, in the visited network's range or at nobody's desk. |
| [USSI Sunset Readiness](https://saano-io.pages.dev/tools/ussi-sunset-readiness/) | Counts the USSD sessions that stop when 3G and 2G are switched off, service by service, and says whether the phone, the network or the kind of session is in the way. |

### SIM and subscriber life

Swaps, barring, recycled numbers and device checks.

| Tool | What it does |
|---|---|
| [Swap Signal Finder](https://saano-io.pages.dev/tools/swap-signal-finder/) | Scores every SIM swap by what came with it: another phone, a sudden change of place, a PIN reset, a large sum leaving, a remote channel. It then names the agents or shops with more high scores than chance allows. |
| [Old SIM Afterlife](https://saano-io.pages.dev/tools/old-sim-afterlife/) | Shows how long an old SIM keeps working after it was replaced or the number was ported away: which ones still registered, called, received SMS or used data, and at which node. |
| [Empty Field Reader](https://saano-io.pages.dev/tools/empty-field-reader/) | Reads a subscriber register field by field and separates what is filled from what is usable: blanks, filler words, impossible dates, wrong lengths, copied numbers and one identity on many lines. |
| [Subscriber DB Blackout](https://saano-io.pages.dev/tools/subscriber-db-blackout/) | Works out what fails, and for how many people, minute by minute while the subscriber database (HLR, HSS or UDM) is away, and whether it can carry the rush when everyone comes back. |
| [Barred But Working](https://saano-io.pages.dev/tools/barred-but-working/) | Finds lines that CRM or billing shows as barred while the network still serves them, with the service, the node, the days it went on and what the traffic was worth. |
| [Paid But Still Cut](https://saano-io.pages.dev/tools/paid-but-still-cut/) | Follows every payment on a cut line until the service is back: how long each step takes, which lines are stuck and at which step, by payment channel, and the revenue days lost while a paying customer waits. |
| [Number Quarantine Gate](https://saano-io.pages.dev/tools/number-quarantine-gate/) | Decides block by block which used phone numbers can go to a new customer: old enough under your rule, no longer called, and no longer tied to somebody's wallet, bank alerts or messaging account. |
| [EIR Fail Open Lab](https://saano-io.pages.dev/tools/eir-fail-open-lab/) | Compares the two rules a network can follow when the device register (EIR) is silent or slow: let every phone in, or refuse every phone. It counts who is wrongly let in and who is wrongly refused, with your traffic. |
| [Device Data Trail](https://saano-io.pages.dev/tools/device-data-trail/) | Checks the quality of IMEI records: length, check digit, filler values and type codes that are not in your list. It then finds one device on many SIMs and one SIM in many devices. |

### Call record analysis

What call and data records say about movement, demand, churn, fraud and leaks.

| Tool | What it does |
|---|---|
| [Flow Map](https://saano-io.pages.dev/tools/flow-map/) | Turns cell events into trips between zones: who moves is never shown, only how many people go from where to where, in the morning and in the evening. |
| [Home Anchor](https://saano-io.pages.dev/tools/home-anchor/) | Works out, for each hashed subscriber, the place where they sleep and the place where they spend the working day, and gives you the number of people per zone. |
| [Churn Weather](https://saano-io.pages.dev/tools/churn-weather/) | Learns from your past months who tends to leave, tests itself on a later month it has not seen, and forecasts the coming month for each customer segment with the main reasons. |
| [Bypass Web](https://saano-io.pages.dev/tools/bypass-web/) | Finds groups of SIMs that bring international calls in as local ones, by following shared devices, shared cells and shared called numbers out from the cases you already know. |
| [Leak Seismograph](https://saano-io.pages.dev/tools/leak-seismograph/) | Watches the hourly totals of records and money as they pass from switch to bill, and marks the hour and the hand-over where they start to go missing. |
| [Demand Terrain](https://saano-io.pages.dev/tools/demand-terrain/) | Forecasts weekly traffic for every cell or zone twelve weeks ahead with a margin, and gives you the cells that will pass their limit and the week it happens. |
| [Silent Zones](https://saano-io.pages.dev/tools/silent-zones/) | Shows the places where calls break off or have to be made twice far more often than elsewhere, ranked by the number of people who went through it. |
| [Sunset Planner](https://saano-io.pages.dev/tools/sunset-planner/) | Plans the switch-off of 3G or 2G from call records: who still depends on it in each sector, what they would lose, and which sectors to close in which wave so that the fewest people are hurt. |
| [Visitor Arcs](https://saano-io.pages.dev/tools/visitor-arcs/) | Follows foreign visitors on your network by home operator: how many came this week against that partner's own normal week, which partner vanished overnight, and whether the money matches the partner files. |
| [CDR Autopilot](https://saano-io.pages.dev/tools/cdr-autopilot/) | Runs your own list of controls over a day of call records and puts each result in the queue of the person who owns it, with pass or fail, the trend and the records behind it. |

### Compliance and regulation

For regulators, compliance teams and the people they inspect.

| Tool | What it does |
|---|---|
| [Default Drift Scanner](https://saano-io.pages.dev/tools/default-drift-scanner/) | Compares the settings on your nodes with your own secure baseline, and separates what was never changed from the factory value, what moved later, and what runs on an approval that has ended. |
| [Emergency Path Readiness](https://saano-io.pages.dev/tools/emergency-path-readiness/) | Turns emergency test calls into a readiness matrix by technology, zone and SIM condition, and names each place where a caller would not reach the right centre with a location, in time. |
| [Hardening Sprint Planner](https://saano-io.pages.dev/tools/hardening-sprint-planner/) | Puts open security findings into sprints so that each hour of work takes away as much risk as it can, within team hours, dependencies and change windows, and shows what that gains over working in order of arrival. |
| [Interconnect Shield Check](https://saano-io.pages.dev/tools/interconnect-shield-check/) | Reads the log of an agreed test of your signalling firewall and works out, message by message, what was stopped, what slipped through and which partner loses traffic that it is allowed to send. |
| [Manual Defect Tracker](https://saano-io.pages.dev/tools/manual-defect-tracker/) | Follows the errors your engineers found in supplier documents: which entries are the same error, how long each has been open, whether the newest version still carries it, and which of your procedures rest on the wrong text. |
| [SCAS Readiness Matrix](https://saano-io.pages.dev/tools/scas-readiness-matrix/) | Sets each network product against the 3GPP security assurance specifications that apply to it, and shows which test reports still count, which are stale and which are missing. |
| [Country Compliance Pack](https://saano-io.pages.dev/tools/country-compliance-pack/) | Joins your list of obligations in each country with the evidence you hold, and builds one pack per country: what is due, what backs it, what is missing, who owns it and which statements still need a signature. |
| [Advisory Composer](https://saano-io.pages.dev/tools/advisory-composer/) | Works out a CVSS v3.1 base score, then writes the advisory around it: affected and corrected versions, workaround and timeline, as a readable document and as a CSAF 2.0 file for machines. |
| [Evidence Trail Explorer](https://saano-io.pages.dev/tools/evidence-trail-explorer/) | Draws what rests on what in an audit file, finds the controls and findings that hang on a single source or on none, and checks each loaded file against the fingerprint in your register. |
| [Audit Sampling Planner](https://saano-io.pages.dev/tools/audit-sampling-planner/) | Works out how many records an audit has to check, picks them at random in a way anyone can repeat, and says what the errors found allow you to conclude about the whole list. |
| [Clause Coverage Heatmap](https://saano-io.pages.dev/tools/clause-coverage-heatmap/) | Lays your tests and evidence over the clauses of a standard or regulation and shows which clauses have nothing behind them, which hang on one weak item, and where work was spent twice. |
| [Severity Calibrator](https://saano-io.pages.dev/tools/severity-calibrator/) | Compares how several reviewers graded the same findings, measures how far they agree, shows who grades high or low, and gives a severity with those habits taken out. |
| [RURA Obligation Map](https://saano-io.pages.dev/tools/rura-obligation-map/) | Lists what a telecom licensee in Rwanda owes the regulator, from four regulations read at the source, with the owner, the evidence, the next date and whatever is late or has nobody behind it. |
| [QoS KPI Definition Check](https://saano-io.pages.dev/tools/qos-kpi-definition-check/) | Sets your KPI formulas against the public 3GPP definitions for 2G to 5G, names what is missing, taken out or averaged wrongly, and shows on your counters how far that moves the figure. |
| [Consumer Harm Meter](https://saano-io.pages.dev/tools/consumer-harm-meter/) | Turns faults and billing errors into what people went through: hours without service, money taken wrongly, complaints, and who was hit hardest. Events are ranked by that, not by the number of sites down. |
| [Licensee Inspection Planner](https://saano-io.pages.dev/tools/licensee-inspection-planner/) | Plans which licensees to inspect, when and by which team, so that the few field days a regulator has go where the risk is highest and travel is shared. |
| [Next Release Errata](https://saano-io.pages.dev/tools/next-release-errata/) | Checks a list of known issues against the release you plan to load and the features you use, and leaves you with the ones that matter, a workaround or a test for each, and the questions to settle before a go. |
| [Standards Drift Radar](https://saano-io.pages.dev/tools/standards-drift-radar/) | Finds every 3GPP reference in your documents and compares its version with the current one: behind, wrong release, withdrawn, a draft, or no version at all. |

### Network audit

Evidence, samples and tests an auditor can repeat.

| Tool | What it does |
|---|---|
| [Evidence Locker](https://saano-io.pages.dev/tools/evidence-locker/) | Gives each audit file a SHA-256 fingerprint and locks who, when and what into a chained manifest. Load the files again later and it shows which are the same, changed, missing or new. |
| [Request List](https://saano-io.pages.dev/tools/request-list/) | Turns an audit scope into an evidence request with a sample size for each control, then follows what arrived: complete, in part, late or overdue, by owner, with the date of the next reminder. |
| [Change Matcher](https://saano-io.pages.dev/tools/change-matcher/) | Lays every changing command from the node logs over the approved change tickets and shows what was covered, what ran outside its window, what had no ticket and which tickets were never carried out. |
| [Role Miner](https://saano-io.pages.dev/tools/role-miner/) | Reads who holds which permission and proposes the few roles that explain most of it, then lists rights outside any role, people who hold two duties that must stay apart, and accounts nobody uses. |
| [Drift Radar](https://saano-io.pages.dev/tools/drift-radar/) | Compares each node with its peers of the same kind. The value most of them share becomes the reference, so nodes that drifted stand out even when nobody ever wrote a baseline. |
| [KPI Reperform](https://saano-io.pages.dev/tools/kpi-reperform/) | Recomputes each reported KPI from the raw counters with your own formula. Where the figures differ, it tries the usual mistakes one by one and names the one that gives the reported value. |
| [Asset Hunt](https://saano-io.pages.dev/tools/asset-hunt/) | Puts the asset register, the network's own inventory and a field scan side by side: assets in the books that nobody finds, working units that were never booked, units on the wrong site, and the book value at stake. |
| [PSAP Route Check](https://saano-io.pages.dev/tools/psap-route-check/) | Places every cell in its emergency zone and compares the answer point that should take its calls with the one in the routing table: wrong, closed or missing routes, cells close to a border, and the people they serve. |
| [Clone Catcher](https://saano-io.pages.dev/tools/clone-catcher/) | Finds identities that are in two places at once or travel faster than anyone can: the mark of a copied SIM. Quick changes between neighbouring cells and wrongly placed cells are kept out. |
| [Area Experience Audit](https://saano-io.pages.dev/tools/area-experience-audit/) | Works out the service quality of each area again from summed cell counters, so busy cells count for the people they serve. Areas that look good only because quiet cells pull the average up are named, with their true place in the ranking. |

### Network security

Planning and checking for the team that defends the network.

| Tool | What it does |
|---|---|
| [Attack Surface Atlas](https://saano-io.pages.dev/tools/attack-surface-atlas/) | Shows which of your nodes can be reached from the internet or from partners, zone by zone, and which of them nobody owns or nobody has patched. |
| [Crypto Quantum Clock](https://saano-io.pages.dev/tools/crypto-quantum-clock/) | Works out which systems are already late for post-quantum cryptography, from how long their data must stay secret, how long the change takes and the year you plan for. |
| [Detection Coverage Navigator](https://saano-io.pages.dev/tools/detection-coverage-navigator/) | Compares your detection rules with the attack techniques that matter to you and marks each technique as covered, untested or blind. |
| [Component Exposure Ledger](https://saano-io.pages.dev/tools/component-exposure-ledger/) | Matches the components inside your software against security advisories and lists every affected system, those facing the internet first, with the version that fixes each. |
| [Privilege Path Mapper](https://saano-io.pages.dev/tools/privilege-path-mapper/) | Follows accounts through groups inside groups to the systems that matter most, names the administrators nobody approved and the few memberships to remove. |
| [Attack Chain Breaker](https://saano-io.pages.dev/tools/attack-chain-breaker/) | Takes the threat model you drew, with the controls that stop each step, and finds the smallest or cheapest set of controls that breaks every chain. |
| [Purple Team Planner](https://saano-io.pages.dev/tools/purple-team-planner/) | Turns a list of techniques to exercise into a week by week plan that respects owners, hours and readiness, and shows how much proved detection each week adds. |
| [Detection Rule Drafter](https://saano-io.pages.dev/tools/detection-rule-drafter/) | Writes a detection rule in the open Sigma format from a few fields and tries it at once on your log: what it catches, what it raises wrongly and what it misses. |
| [Containment Playbooks](https://saano-io.pages.dev/tools/containment-playbooks/) | Writes the order in which to contain an incident on your own nodes: who does each step, who approves it, what customers notice and how to undo it. |
| [Threat Exposure Brief](https://saano-io.pages.dev/tools/threat-exposure-brief/) | Turns a list of security findings into one page for managers: which services are exposed, for how long, whether it is getting better, and three decisions to take. |
| [CISO Risk Board](https://saano-io.pages.dev/tools/ciso-risk-board/) | Works out what security incidents may cost in a year, how likely a very bad year is, and which planned controls save more than they cost. |
| [Vendor Security Questions](https://saano-io.pages.dev/tools/vendor-security-questions/) | Picks the security questions that fit one supplier, scores the answers against the evidence shown, and says what to settle before you sign and when to look again. |

### Radio planning

Codes, links, coverage and exposure on the map.

| Tool | What it does |
|---|---|
| [Code Planner](https://saano-io.pages.dev/tools/code-planner/) | Finds cells that share a code with a neighbour on 2G, 3G, 4G and 5G layers, and gives new sites PCI, scrambling, BSIC and PRACH codes that clash with nobody. |
| [Link Budget](https://saano-io.pages.dev/tools/link-budget/) | Works out how far a cell reaches on each band, outdoors, in a car and indoors, and whether the uplink or the downlink runs out first. |
| [Coverage Prediction](https://saano-io.pages.dev/tools/coverage-prediction/) | Draws the coverage your sites should give, square by square, tunes it on a drive test, and lists the gaps with the number of users inside each one. |
| [User Coverage Map](https://saano-io.pages.dev/tools/user-coverage-map/) | Maps the signal that customers' phones really measured, indoors and out, and ranks the weak and the overlapping areas by the number of users inside. |
| [New Site Ranker](https://saano-io.pages.dev/tools/new-site-ranker/) | Ranks your candidate sites by the coverage gap each would close, the load it would take off full cells and the complaints around it, and shows what each score is made of. |
| [Plan vs Live](https://saano-io.pages.dev/tools/plan-vs-live/) | Compares the planning database with the live network and with where each cell really hands over, and says for every difference whether to correct the plan or to visit the site. |
| [Drive Test Analyser](https://saano-io.pages.dev/tools/drive-test-analyser/) | Turns a drive-test export into signal and quality maps, finds sectors whose feeders are crossed, and passes or fails the cluster on your own acceptance criteria. |
| [EMF Compliance](https://saano-io.pages.dev/tools/emf-compliance/) | Works out how far from each antenna the exposure limit is met, all carriers added together, and checks every terrace, balcony and street against it. |

### Radio performance

Which cells are worst, why, and what to change.

| Tool | What it does |
|---|---|
| [KPI Dashboard](https://saano-io.pages.dev/tools/kpi-dashboard/) | Works out your KPIs for every cell, site and cluster with your own formulas, then ranks today's cells against their own last seven days. The cell at the top of the list is the one that got worse the most. |
| [Throughput Doctor](https://saano-io.pages.dev/tools/throughput-doctor/) | Says why each slow cell is slow. It reads load, radio quality and uplink interference at the cell's own busy hour and sorts the slow cells into those that need capacity, those that need tuning and those with interference. |
| [Neighbour Audit](https://saano-io.pages.dev/tools/neighbour-audit/) | Checks every handover relation between your cells and gives you two lists: relations to add and relations to delete. Each line carries the distance and the handover figures that put it there. |
| [5G NSA Analyser](https://saano-io.pages.dev/tools/5g-nsa-analyser/) | Follows each 5G phone on an LTE cell through the steps that should give it 5G, and counts where it is lost. The cells to fix come out as two lists, one for the LTE team and one for the 5G team. |
| [Interference Hunter](https://saano-io.pages.dev/tools/interference-hunter/) | Finds the cells with high uplink interference and says what kind it is: a source outside your network, a bad connector or antenna (PIM), or your own neighbouring cells. For an outside source it also estimates where to search. |
| [Overshoot Finder](https://saano-io.pages.dev/tools/overshoot-finder/) | Finds cells that serve phones far behind the neighbouring sites, from the timing advance your network already measures. For each one it proposes a downtilt and shows where the edge of the cell should move. |
| [Capacity Forecast](https://saano-io.pages.dev/tools/capacity-forecast/) | Tells you when each cell will be full, from the way its busy hour has grown so far. The upgrade list comes in date order, with the last day on which each upgrade can be ordered. |
| [Acceptance Check](https://saano-io.pages.dev/tools/acceptance-check/) | Checks every cell against your own acceptance rules after a swap, an upgrade or a new release. You see which cells pass, which ones hold the sign-off, and the counters behind each failure. |
| [VoLTE End-to-End](https://saano-io.pages.dev/tools/volte-end-to-end/) | Takes every dropped voice call of a week and says on which side it was lost: radio, packet core, IMS or the phone itself. Each team gets its own list, with the worst cells or nodes first. |
| [Call Failure Explorer](https://saano-io.pages.dev/tools/call-failure-explorer/) | Searches two weeks of voice calls for failures that have something in common: the same cell, the same phone model, the same software or the same street. The patterns are ranked by how many failures would go away if you fixed them. |

### Network configuration

What the network is set to, against what it should be.

| Tool | What it does |
|---|---|
| [Config Workbook](https://saano-io.pages.dev/tools/config-workbook/) | Reads the configuration exports of all your vendors, puts every object in one workbook and lists the clashes: repeated cell codes, carriers outside their band, out-of-date border definitions and neighbours that no longer exist. |
| [Parameter Audit](https://saano-io.pages.dev/tools/parameter-audit/) | Checks every cell setting twice: against the range that the vendor documents for the node's release, and against your own golden value for that type of cell. It lists the cells to correct with the value to put back. |
| [Config Compare](https://saano-io.pages.dev/tools/config-compare/) | Compares nightly configuration exports object by object and lists every value that changed. Each change is matched with your change records, so you see the ones nobody recorded and the hour at which a KPI of the same cell moved. |
| [Licence Check](https://saano-io.pages.dev/tools/licence-check/) | Counts, for each licensed feature, how much you pay for, how much is switched on and how much is really used. It names the licences that were never activated and the cells that run a feature without a licence. |
| [Change Script](https://saano-io.pages.dev/tools/change-script/) | Turns a change list into two scripts: one that makes the change and one that puts back every value the cells carry now. A row with a value outside the documented range, or with a cell that is not in the network, is held back with the reason. |
| [Swap Mapper](https://saano-io.pages.dev/tools/swap-mapper/) | Carries each cell's settings from the old vendor to the new one by what they do, not by their name, and converts the units and steps. It lists what has no counterpart, and after the cutover it shows which cells perform worse than before. |

### Radio capacity sharing

Who gets the air time and power in a cell.

| Tool | What it does |
|---|---|
| [PRB Class Split](https://saano-io.pages.dev/tools/prb-class-split/) | Splits the used resource blocks of every cell by service class and hour, says which class fills the busy hour, and lists the cells over your limit with the class that puts them there. |
| [Slice PRB Quota Planner](https://saano-io.pages.dev/tools/slice-prb-quota-planner/) | Checks the minimum, maximum and dedicated block shares of your slices against the rules and against real demand, then searches for the minimum shares that leave the least weighted demand unserved. |
| [Voice PRB Guard](https://saano-io.pages.dev/tools/voice-prb-guard/) | Works out how many resource blocks each cell must keep for voice over LTE or 5G, from the codec, the coverage of its callers and your blocking target, and what that reserve costs data. |
| [UMTS Code/Power Split](https://saano-io.pages.dev/tools/umts-code-power-split/) | Lays the codes of every 3G cell into the spreading code tree, splits its downlink power between voice, high speed data and control, and says whether codes or power will stop the next voice calls. |
| [GSM Timeslot Split](https://saano-io.pages.dev/tools/gsm-timeslot-split/) | Shares the timeslots of each GSM cell between voice, packet data and signalling: it works out who is blocked today and gives the split that meets your target with the least half rate and no needless hardware. |
| [Layer Steer Planner](https://saano-io.pages.dev/tools/layer-steer-planner/) | Finds the most even load that a sector's frequency layers can reach, given what each group of devices supports and where each layer has coverage, and lists how much traffic to steer from which layer to which. |

### Alarms and faults

From an alarm flood to the one fault behind it.

| Tool | What it does |
|---|---|
| [Storm Root Finder](https://saano-io.pages.dev/tools/storm-root-finder/) | Takes a burst of alarms and your topology, and names the one object above most of them, with the share it explains and the alarms it leaves over. |
| [Clearance Walker](https://saano-io.pages.dev/tools/clearance-walker/) | Puts standing alarms in the order to clear them, cause before effect, and walks you through one step at a time with the alarms that should disappear at each. |
| [Threshold Ladder Audit](https://saano-io.pages.dev/tools/threshold-ladder-audit/) | Checks the warning, minor, major and critical thresholds of each counter for wrong order, missing steps and clear values too close to raise, then counts how often each would have fired. |
| [Link Fault Doctor](https://saano-io.pages.dev/tools/link-fault-doctor/) | Reads both ends of fibre, microwave and Ethernet links against your design and datasheet limits, and says which end, which direction and which part to check first. |
| [Escalation Pack](https://saano-io.pages.dev/tools/escalation-pack/) | Turns an incident timeline and its evidence files into an escalation your vendor or partner cannot send back: severity by your matrix, SHA-256 of every file, and what is still missing. |
| [Alarm Noise Profiler](https://saano-io.pages.dev/tools/alarm-noise-profiler/) | Measures how much alarm noise one operator carries, against the public ISA-18.2 and EEMUA 191 figures, and shows what is left if the loudest sources are quietened. |

### Operations and sites

Sites, tickets, daily reports and power.

| Tool | What it does |
|---|---|
| [Alarm Analyser](https://saano-io.pages.dev/tools/alarm-analyser/) | Turns a month of alarm history into a ranking of sites by outage minutes, with the likely cause of each outage and the faults that come back after a visit. |
| [Node Fault Timeline](https://saano-io.pages.dev/tools/node-fault-timeline/) | Puts alarms, node logs, restarts and hardware swaps of a node on one clock, follows serial numbers from node to node, and shows which faults came back after a swap. |
| [Vendor Ticket Pack](https://saano-io.pages.dev/tools/vendor-ticket-pack/) | Checks the files collected for a fault against the vendor's list, names what is still missing with node and time, masks identities and packs the rest with an index. |
| [Daily RAN Report](https://saano-io.pages.dev/tools/daily-ran-report/) | Turns the daily KPIs, alarms, configuration snapshots and tickets into one morning report: the worst cells, what happened around each of them, and a list of actions with owners. |
| [Sunset Readiness](https://saano-io.pages.dev/tools/sunset-cell-readiness/) | Sorts your 2G and 3G cells into three switch-off waves from the traffic they still carry and the 4G voice coverage over the same ground, and names the cells whose users or machines cannot move yet. |
| [Site Energy Baseline](https://saano-io.pages.dev/tools/site-energy-baseline/) | Works out what each site uses from grid, diesel and solar, the CO2 that follows, and where energy can be saved: cells that could sleep at night and generators that burn or run more than they should. |

### Daily patrol

The checks a careful engineer does every day.

| Tool | What it does |
|---|---|
| [Morning Edition](https://saano-io.pages.dev/tools/morning-edition/) | Compares last night's alarms, KPIs and changes with the same weekday of earlier weeks and lays the result out as a front page, worst site first. |
| [Patrol Calendar](https://saano-io.pages.dev/tools/patrol-calendar/) | Works out how often each site or node deserves a check, from how often it fails and how many users it serves, and fits the checks into the hours your team has. |
| [Heal Monitor](https://saano-io.pages.dev/tools/heal-monitor/) | Reads the log of your automatic recovery actions and separates the ones that cured the fault from the ones that only pushed it away for a few hours. |
| [Heal Loop](https://saano-io.pages.dev/tools/heal-loop/) | Runs a list of proposed automatic fixes through five safety gates and shows which would be allowed, held for a person or blocked, each with its reason. |
| [Storm Reader](https://saano-io.pages.dev/tools/storm-reader/) | Finds the alarm storms in a history and takes each one apart: how fast it rose, when it peaked, how long the tail was, and which alarms always arrive together. |
| [Countdown Board](https://saano-io.pages.dev/tools/countdown-board/) | Puts everything that will run out on one board, soonest first: certificates, licences, contracts and batteries by date, and filling counters by their trend. |
| [Hot Spot Lens](https://saano-io.pages.dev/tools/hot-spot-lens/) | Tells areas where a KPI is bad together from single bad sites, with the Getis-Ord Gi* statistic, and draws both on a map. |
| [What Changed](https://saano-io.pages.dev/tools/what-changed/) | Ranks the changes made before an incident by how close they are in time and in the network and by the record of their type, and says what would clear each suspect. |
| [Field Route](https://saano-io.pages.dev/tools/field-route/) | Turns a day's list of site visits into a route for each team, with arrival times that respect priority, opening hours and the end of the working day. |
| [Experience Pulse](https://saano-io.pages.dev/tools/experience-pulse/) | Counts what people went through: minutes without service and minutes on a slow cell, times the users who were there, hour by hour and area by area. |

### Paging

How phones are found, what it costs and how to change it safely.

| Tool | What it does |
|---|---|
| [Paging Split](https://saano-io.pages.dev/tools/paging-split/) | Splits the paging channel by service and technology from your own counters, and shows how much of it goes to repeats and to phones that never answer. |
| [Paging Policy Designer](https://saano-io.pages.dev/tools/paging-policy-designer/) | Tries every order of paging stages, from the last cell to the whole tracking area list, and picks for each service the cheapest one that still finds enough phones within its time limit. |
| [Marking Chain Check](https://saano-io.pages.dev/tools/marking-chain-check/) | Follows the priority mark of each service from QCI or 5QI through DSCP and the paging policy indicator to the paging priority, and names the node where it is lost or mixed with another. |
| [SMS Paging Path](https://saano-io.pages.dev/tools/sms-paging-path/) | Works out what each SMS path (5G NAS, SGs, IMS and MAP) costs in cell pages for every message delivered, and finds messages for which two paths paged the same phone at once. |
| [Paging Load Budget](https://saano-io.pages.dev/tools/paging-load-budget/) | Turns your paging settings into the number of pages one cell can send, compares it with the load of each tracking area, and says which areas to split and into how many. |
| [Paging Change Proof](https://saano-io.pages.dev/tools/paging-change-proof/) | Tells from before and after figures whether a paging change made things better, worse or neither, by comparing the changed areas with areas that were left alone. |

### Overload and priority

What goes first and what is dropped when the core is full.

| Tool | What it does |
|---|---|
| [Shed Order Proof](https://saano-io.pages.dev/tools/shed-order-proof/) | Checks, minute by minute, whether an overloaded node dropped the traffic you agreed to drop first, and counts the important requests it refused while less important ones were still served. |
| [DDN Throttle Planner](https://saano-io.pages.dev/tools/ddn-throttle-planner/) | Chooses the downlink data notification delay and throttling factor that keep your MME under its load ceiling, and says what each costs in waiting time and in notifications held back. |
| [Signalling Priority Matrix](https://saano-io.pages.dev/tools/signalling-priority-matrix/) | Lines up the priority values you set on GTP-C, Diameter and the 5G service interfaces and finds every pair of message classes whose order is turned round or lost, on a protocol or at a translation between two. |
| [Slice Isolation Lens](https://saano-io.pages.dev/tools/slice-isolation-lens/) | Tests whether a busy slice slows another one down: for every pair it measures how the first one's demand moves the second one's delay, at which lag, and when a slice got less than its guaranteed share. |
| [Device Class Splitter](https://saano-io.pages.dev/tools/device-class-splitter/) | Splits signalling by kind of device with your own type code map, and shows which class makes more than its share, reports in step or is refused so often that it deserves its own policy. |
| [Priority Admission Check](https://saano-io.pages.dev/tools/priority-admission-check/) | Works out from your allocation and retention settings which service can push out which, finds protected services that can still be pushed out, and plays new requests into a full cell to see who is refused and who is dropped. |

### Core integration

Adding, moving and connecting core nodes without a clash.

| Tool | What it does |
|---|---|
| [Identity Clash](https://saano-io.pages.dev/tools/identity-clash/) | Compares the identities planned for new core nodes with those already in use, and finds duplicates, overlapping ranges, values of the wrong size and AMF identities that turn into another node's MME identity. |
| [CIC Align](https://saano-io.pages.dev/tools/cic-align/) | Compares the circuit identification codes on both ends of ISUP and BICC trunk groups, timeslot by timeslot, and finds circuits that are missing, numbered differently, one-way or blocked at one end. |
| [GT Route Guard](https://saano-io.pages.dev/tools/gt-route-guard/) | Follows global title numbers through the translation tables of all your STPs and finds loops, gaps in number ranges, entries that can never answer and routes without a backup. |
| [Realm Route Guard](https://saano-io.pages.dev/tools/realm-route-guard/) | Follows Diameter requests for each roaming partner and application through the realm tables of all your agents, and finds loops, missing routes, wrong peers, badly written realms and routes without a backup. |
| [Pool Shift Planner](https://saano-io.pages.dev/tools/pool-shift-planner/) | Plans how to take one MME or AMF out of a pool and bring it back: weight steps, subscribers moved each hour, load on the others and what happens if a second member fails meanwhile. |
| [Rehome Batch Planner](https://saano-io.pages.dev/tools/rehome-batch-planner/) | Sorts sites that move to another controller or core node into nights, keeps neighbours with many handovers together, picks the cheapest hours and shows what is split and for how long. |
| [UPF Open Guard](https://saano-io.pages.dev/tools/upf-open-guard/) | Decides whether a new UPF may take traffic: it reads the test results, address pools, routes and N4 rules, and answers open or not open with every reason and what would clear it. |
| [CNF Fit Check](https://saano-io.pages.dev/tools/cnf-fit-check/) | Places the pods of a cloud-native core on your worker nodes by CPU, memory, huge pages, SR-IOV functions and spreading rules, and shows what does not fit, also when one worker is lost. |
| [UAT Gate Pack](https://saano-io.pages.dev/tools/uat-gate-pack/) | Holds acceptance test runs, defects and requirements against your exit criteria, says which criteria are met and how much is missing, and builds the pack for the signature. |
| [Touch List](https://saano-io.pages.dev/tools/touch-list/) | Starts from one node that will change and follows the dependencies to everything it touches: what stops, what loses its spare way, how many steps away it is, whom to tell and which tests to run. |

### Prepaid voice and CAMEL

Live charging for prepaid voice at home and abroad.

| Tool | What it does |
|---|---|
| [CAMEL Reach Map](https://saano-io.pages.dev/tools/camel-reach-map/) | Shows in which partner networks your prepaid roamers cannot be charged while they call, text or use data, because the visited node offers a lower CAMEL phase than the service needs. |
| [SCP Outage Simulator](https://saano-io.pages.dev/tools/scp-outage-simulator/) | Plays an outage of the prepaid control point against your real call attempts, and shows how many calls are refused, how many run free, and which default setting costs the least for each trigger. |
| [CAP Dialogue Ladder](https://saano-io.pages.dev/tools/cap-dialogue-ladder/) | Draws each prepaid call dialogue between the switch and the control point, and flags the answers that never came, operations in the wrong order, and talk time that was not charged. |
| [SCP Route Guard](https://saano-io.pages.dev/tools/scp-route-guard/) | Follows each prepaid trigger from the switch through the STPs to the control point, and finds the numbers that do not match, the triggers with one route only and the load on each SCP. |
| [VoLTE Prepaid Parity](https://saano-io.pages.dev/tools/volte-prepaid-parity/) | Puts the same prepaid test calls on 2G or 3G and on VoLTE side by side, and shows where the price, the announcement, the cut-off or the result is not the same. |

### Value added services

SMS, USSD, ring-back tones and forwarding, step by step.

| Tool | What it does |
|---|---|
| [SMS Delivery Funnel](https://saano-io.pages.dev/tools/sms-delivery-funnel/) | Follows each text message from submission to receipt, and shows for each service where messages are lost, why, and how long the delivered ones took. |
| [USSD Session Doctor](https://saano-io.pages.dev/tools/ussd-session-doctor/) | Reads the step log of your USSD code and shows at which menu people leave, whether they gave up, ran out of time or were cut by the network, and how close their thinking time is to the session timer. |
| [CRBT Path Check](https://saano-io.pages.dev/tools/crbt-path-check/) | Checks calls to lines with a ring-back tone: whether the tone was played, whether the caller could hear it, whether it was the right one, how much later it starts and how many circuits it holds. |
| [Forwarding Loop Audit](https://saano-io.pages.dev/tools/forwarding-loop-audit/) | Turns your call forwarding register into a map of who sends calls to whom, and finds loops, long chains and calls sent to foreign or costly numbers. |
| [Supp Service Parity](https://saano-io.pages.dev/tools/supp-service-parity/) | Compares the supplementary services of each subscriber in the HLR with those in IMS, and shows which forwarding, barring or caller identity settings change when a customer moves to VoLTE. |

### Telco cloud

Servers, clusters and certificates under the network functions.

| Tool | What it does |
|---|---|
| [Server NUMA Fit](https://saano-io.pages.dev/tools/server-numa-fit/) | Places virtual machines or pods so that each one keeps its cores, memory and network card on one socket, and shows what crosses sockets today and what will not fit. |
| [Flavor Pinning Check](https://saano-io.pages.dev/tools/flavor-pinning-check/) | Holds OpenStack flavours against what each network function asks for: pinned cores, page size, NUMA nodes, threads. It also finds flavours that contradict themselves and hosts that take both kinds. |
| [Cluster Health Gate](https://saano-io.pages.dev/tools/cluster-health-gate/) | Reads the output of four kubectl commands and answers one question before a change: go or no-go, with every node and pod that stands in the way. |
| [CNF Resilience Audit](https://saano-io.pages.dev/tools/cnf-resilience-audit/) | Reads the Kubernetes manifests of your network functions and shows which ones stop when a single node goes, and which protections are missing or too weak. |
| [Platform Alarm Triage](https://saano-io.pages.dev/tools/platform-alarm-triage/) | Turns the open alerts of Prometheus Alertmanager into incidents with one first cause each, drafts the inhibition rules that would have kept the rest quiet, and finds silences that hide critical alerts. |
| [Backup Cert Watch](https://saano-io.pages.dev/tools/backup-cert-watch/) | Reads certificates and a list of backup jobs in your browser and shows what expires, which certificate no longer matches its issuer, and which system could not be restored within your limit. |

### Network automation

Automatic actions, delay and accelerators, judged on their logs.

| Tool | What it does |
|---|---|
| [Closed Loop Audit](https://saano-io.pages.dev/tools/closed-loop-audit/) | Reads the log of what your automatic loops changed and shows which settings swing back and forth, which changes had no evidence or broke the allowed range, and whether the target KPI gained. |
| [RTT Health Bands](https://saano-io.pages.dev/tools/rtt-health-bands/) | Learns the normal round trip time of every path for each hour of the day, then separates the paths that became sick from the ones that are only far away. |
| [Inference Pulse](https://saano-io.pages.dev/tools/inference-pulse/) | Turns the request log of a model server into the figures its users feel: wait for the first token, writing speed, queue and errors, by hour, by prompt size and by server. |
| [GPU Headroom](https://saano-io.pages.dev/tools/gpu-headroom/) | Reads the use log of your accelerator cards and shows the room left on each, the date it fills up, and how the same work packs onto fewer cards. |
| [Uplink Experience Guard](https://saano-io.pages.dev/tools/uplink-experience-guard/) | Finds the cells where video calls and live uploads fall below the rate they need, and says whether the phones ran out of power or the cell ran out of room. |
| [Benchmark Gap Map](https://saano-io.pages.dev/tools/benchmark-gap-map/) | Compares several systems, teams or regions with a reference, task by task, and separates the gaps that are real from the ones that chance alone could produce. |

### Peak season

Christmas and New Year traffic: before, during, after.

| Tool | What it does |
|---|---|
| [Festive Peak Forecaster](https://saano-io.pages.dev/tools/festive-peak-forecaster/) | Forecasts the busiest hour of each service for every festive day, with a range, from past seasons and this year's normal weeks, and tests itself on last season. |
| [Headroom Board](https://saano-io.pages.dev/tools/headroom-board/) | Shows which node pools can carry the expected peak with their largest unit lost, ranks the rest, and says how much load to move and how many units to add. |
| [Storm Brake Audit](https://saano-io.pages.dev/tools/storm-brake-audit/) | Checks the overload controls along a signalling chain: which are missing, off, untested or set too high, which node brakes first, and which node would be flooded in a storm. |
| [Scale Out Ready](https://saano-io.pages.dev/tools/scale-out-ready/) | Compares how long each network function takes to add capacity with how fast the load climbs, and says which arrive late, by how much, and when to order instead. |
| [Freeze Gate](https://saano-io.pages.dev/tools/freeze-gate/) | Holds each planned change against the freeze calendar, its exception, its risk and its rollback, and answers go, wait or refuse, with the first free slot for those that wait. |
| [Midnight Watch](https://saano-io.pages.dev/tools/midnight-watch/) | Follows per-minute counts around midnight against the band earlier nights allow, gives the minute a warning is certain, and shows which service broke first. |

### Restore and changeover

Backups that restore and changes that can be undone.

| Tool | What it does |
|---|---|
| [Restore Proof Board](https://saano-io.pages.dev/tools/restore-proof-board/) | Separates the systems you can prove you can restore from those that are only backed up, by testing each claim against its targets and against everything it stands on. |
| [Point Of No Return](https://saano-io.pages.dev/tools/point-of-no-return/) | Finds the last minute of a cutover night at which you can still undo everything before the window closes, for the plan as written and for the delays you try. |
| [Failover Drill Composer](https://saano-io.pages.dev/tools/failover-drill-composer/) | Writes the script of a failover drill: which system goes first, who does what at which minute, what to check, when to stop and which evidence to keep. |

### Executive desk

One page each for the people who decide.

| Tool | What it does |
|---|---|
| [Revenue At Risk](https://saano-io.pages.dev/tools/revenue-at-risk/) | Shows which network nodes can stop a paying service on their own, how much revenue per hour rests on each one, and whether a second node would pay for itself. |
| [License Value Ledger](https://saano-io.pages.dev/tools/license-value-ledger/) | Compares the software licences you bought with the most you ever used, and turns the gap into the sum to negotiate at each renewal. |
| [Capacity Runway](https://saano-io.pages.dev/tools/capacity-runway/) | Works out when each shared resource runs out, the last day an order can still arrive in time, and what those orders cost in each quarter. |
| [Energy Cost Lens](https://saano-io.pages.dev/tools/energy-cost-lens/) | Puts a price on the energy of every site and every gigabyte carried, then names the sites that cost too much for their size and what fixing them would save. |
| [Board Risk Register](https://saano-io.pages.dev/tools/board-risk-register/) | Turns a risk register into one board page in money: the top risks by expected and by worst loss, what moved since last quarter, and which controls are late. |
| [Growth Feature Map](https://saano-io.pages.dev/tools/growth-feature-map/) | Picks the features that bring the most value a year inside your effort budget, puts them in an order that respects what depends on what, and says why the rest is left out. |

### Management view

Scores, costs and cases for managers.

| Tool | What it does |
|---|---|
| [Network Scorecard](https://saano-io.pages.dev/tools/network-scorecard/) | Puts the health of the network on one page: each KPI against its target for the last closed month or week, the region that moved it, and the open risks with their owners. |
| [Vendor Scorecard](https://saano-io.pages.dev/tools/vendor-scorecard/) | Compares your radio vendors with the same KPI formulas on their own counters, and checks each service level clause in their contracts as it is written. |
| [Outage Cost](https://saano-io.pages.dev/tools/outage-cost/) | Puts a price on every site outage from the traffic its cells normally carry at that hour, and lists the repairs in the order of the money they would save. |
| [Capex Planner](https://saano-io.pages.dev/tools/capex-planner/) | Turns busy-hour trends, coverage gaps and core headroom into a buying plan by quarter: what is needed, by when, and what your budget pays for first. |
| [Regulator QoS Pack](https://saano-io.pages.dev/tools/regulator-qos-pack/) | Checks a quarter of measurements against each quality obligation in your licence, calculated the way the regulator defines it, and drafts the filing. |
| [Ticket and MTTR Insight](https://saano-io.pages.dev/tools/ticket-and-mttr-insight/) | Shows where your engineers' hours went last quarter: which faults took the time, what repairs were waiting for, and which sites keep failing. |
| [Rollout Tracker](https://saano-io.pages.dev/tools/rollout-tracker/) | Counts how many planned sites are really built, on air and accepted, by checking contractor reports against the traffic in the network. |

### Value briefs

Your own figures in, one page for the board out.

| Tool | What it does |
|---|---|
| [CDR Value Brief](https://saano-io.pages.dev/tools/cdr-value-brief/) | Works out what a programme on call records is worth: leak recovered, fraud avoided and customers kept against its cost, in a careful, an expected and a hopeful case. |
| [MNP Value Brief](https://saano-io.pages.dev/tools/mnp-value-brief/) | Shows what mobile number portability does to one operator and to the shared system behind it: customers won and lost each year, the cost of each port, and how many may leave before the case turns negative. |

### Quick checks

One question, one answer, often from a phone.

| Tool | What it does |
|---|---|
| [PCI Clash](https://saano-io.pages.dev/tools/pci-clash/) | Finds the physical cell identities that are free for one new cell, and ranks them by how little they clash with the cells round it. |
| [USSD Text Fit](https://saano-io.pages.dev/tools/ussd-text-fit/) | Measures each USSD menu text against the one-message limit, shows where the phone cuts it, and writes the split or the character swap that makes it fit. |
| [Backoff Watch](https://saano-io.pages.dev/tools/backoff-watch/) | Reads the back-off timers the core sends in its rejects, finds the devices that come back before the time is up, and shows when too many waits end together. |
| [Callback Gap](https://saano-io.pages.dev/tools/callback-gap/) | Finds foreign number ranges that ring your customers once so that they call back at a high price. It measures how fast people call back, what it costs, and how much an early block of the range would have saved. |
| [Codec Match](https://saano-io.pages.dev/tools/codec-match/) | Reads the offers and answers of a call, says which codec, bandwidth and modes were agreed on each leg, and finds the points where the voice is transcoded. |
| [Float Forecast](https://saano-io.pages.dev/tools/float-forecast/) | Forecasts at which hour each mobile money agent runs out of float on the next day, and gives the size and time of the top-up that prevents it. The forecast is tested on days it has not seen, and the score is shown. |
| [Diameter Overload](https://saano-io.pages.dev/tools/diameter-overload/) | Checks from logs whether Diameter clients cut their requests by the share an overloaded server asked for, which priorities they dropped, and where reports came late or ran out. |
| [Free App Check](https://saano-io.pages.dev/tools/free-app-check/) | Checks an app that is promised as free of data charges. It compares your free list with the hosts the app really uses, and finds app traffic that customers paid for and other traffic that slips through for free, with the value of both. |
| [NRF Cache Check](https://saano-io.pages.dev/tools/nrf-cache-check/) | Finds the calls that went to a 5G network function after it had left service, because the caller still held an old discovery answer, and says who lacked the subscription that would have told it. |
| [eSIM Download Funnel](https://saano-io.pages.dev/tools/esim-download-funnel/) | Follows every eSIM download through its six public steps and shows at which step, on which phone model and for what reason customers end up without a profile. |

# More checks

The samples run free. Your own file opens with the 3-day code.

## Telecom radio, core & quality

| Tool | What it returns |
|---|---|
| [PUSCH Power](https://saano-io.pages.dev/tools/pusch-power/) | Ericsson NR UL/DL power: TS 38.213 uplink budget, DL EPRE chain, SSB pathloss reference, AMOS change with read-back and rollback |
| [VoNR Loss](https://saano-io.pages.dev/tools/vonr-loss/) | VoNR DL/UL packet loss per cell, each formula with your numbers, 95 % interval, XLSX report |
| [Site Check](https://saano-io.pages.dev/tools/site-check/) | Nokia LTE/GSM feature switches off against a healthy site, 4G loss after USSD, SDCCH/CCCH shortage |
| [Signalling Cause Decoder](https://saano-io.pages.dev/tools/cause-decoder/) | SIP, Q.850, Diameter, GTPv2, 5GMM causes decoded and ranked |
| [3G Switch-off Readiness](https://saano-io.pages.dev/tools/sunset-readiness/) | VoLTE readiness and 3G-only devices by area against the switch-off |
| [3G Device Census](https://saano-io.pages.dev/tools/device-census/) | Devices that stop working at 3G/2G switch-off and a replacement plan |
| [SIM Onboarding Decoder](https://saano-io.pages.dev/tools/onboarding-decoder/) | SMS after a SIM swap and entitlement answers decoded, the step that leaves VoLTE or Wi-Fi calling off |
| [QoS Return Check](https://saano-io.pages.dev/tools/qos-return/) | Monthly QoS return checked before filing |
| [OTP & SMS Delivery Lens](https://saano-io.pages.dev/tools/otp-lens/) | One-time passwords delivered in time, network by network |
| [Channel Journey X-ray](https://saano-io.pages.dev/tools/channel-xray/) | Where customers drop in a USSD or app journey |

## Fraud & revenue assurance
[SIM-Box Finder](https://saano-io.pages.dev/tools/sim-box-finder/) · [International Bypass Lens](https://saano-io.pages.dev/tools/bypass-lens/) · [SIM-Swap Risk Window](https://saano-io.pages.dev/tools/sim-swap-window/) · [Payment Failure Decoder](https://saano-io.pages.dev/tools/payment-decoder/) · [Collections Reconciler](https://saano-io.pages.dev/tools/reconciler/) · [Settlement Checker](https://saano-io.pages.dev/tools/settlement/)

## Energy, power & data centres
[Site Energy Baseline](https://saano-io.pages.dev/tools/site-energy/) · [Backup Autonomy](https://saano-io.pages.dev/tools/backup-autonomy/) · [Power Reliability Index](https://saano-io.pages.dev/tools/power-reliability/) · [Data Centre PUE](https://saano-io.pages.dev/tools/pue-lens/) · [Meter Loss Finder](https://saano-io.pages.dev/tools/meter-loss/)

## Banking, insurance & microfinance
[Portfolio at Risk](https://saano-io.pages.dev/tools/par-lens/) · [Agent Float](https://saano-io.pages.dev/tools/agent-float/) · [ATM Uptime](https://saano-io.pages.dev/tools/atm-uptime/) · [Claims Red-Flag Scanner](https://saano-io.pages.dev/tools/claims-flags/) · [Motor Loss Ratio](https://saano-io.pages.dev/tools/loss-ratio/) · [Billing Collection](https://saano-io.pages.dev/tools/collection-rate/)

## Public services & transport
[Link SLA Auditor](https://saano-io.pages.dev/tools/link-sla/) · [API & App Health](https://saano-io.pages.dev/tools/api-health/) · [Bus On-Time](https://saano-io.pages.dev/tools/bus-ontime/) · [Fleet Fuel Leak Finder](https://saano-io.pages.dev/tools/fleet-fuel/) · [Water Loss Balance](https://saano-io.pages.dev/tools/water-balance/) · [Turnaround & Backlog](https://saano-io.pages.dev/tools/turnaround/) · [Contact Centre Staffing](https://saano-io.pages.dev/tools/staffing-lens/)

## ERP & e-invoicing (Odoo)
[Deal Sizer](https://saano-io.pages.dev/tools/deal-sizer/) · [Fiscal Check](https://saano-io.pages.dev/tools/fiscal-check/) · [Import Guard](https://saano-io.pages.dev/tools/import-guard/)

## Need this on your own data?

<a href="mailto:saanoainetworks@gmail.com?subject=Root%20cause%20request"><img src="https://raw.githubusercontent.com/saano-io/saano-io/main/rca.svg" alt="Send the log, get a written root cause in 3 days" width="100%"></a>

Send one trace, alarm export or KPI file to **[saanoainetworks@gmail.com](mailto:saanoainetworks@gmail.com?subject=Root%20cause%20request)**. You get the scope and a fixed price before any work starts.

If a tool helped you, a star on this repo helps other engineers find it.

<sub>Prepared by Frutos Kamanzi - Founder SAANO AI NETWORKS · [LinkedIn](https://www.linkedin.com/in/frutos-kamanzi)</sub>
