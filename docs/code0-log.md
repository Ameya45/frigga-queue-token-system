## Task 1: Understanding the codebase
- What I asked: Explain structure, auth flow, request flow, and which files to change for a queue with tokens.
- What CodeZero said: Accurate structure, auth and request flow explanation.
- What I verified myself: Opened requireAuth and taskController and confirmed every query filters by req.user.id.
- What was wrong: It placed tests in server/src/tests (actual path is server/tests), and read "queue with tokens" as a job-queue claim/ack system instead of a customer waiting line.
- Result: Used the structure explanation, corrected the queue design myself.

## Task 2: Planning the queue system
- What I asked: Plan a customer queue token system with atomic ticket numbers and strict owner isolation.
- What CodeZero said: A full plan with models, controllers, routes and tests.
- What I verified myself: Read the plan line by line against my requirements.
- What was wrong: Owner queries filtered by { queue: req.user.id } instead of { owner: req.user.id }. The ticket number would have been off by one because findOneAndUpdate returns the old document unless { new: true } is set. Next, Skip and Done had ticket numbers in the URL although they act on the queue.
- Result: Asked for a revised plan, checked the three fixes, then approved it.

## Task 3: Building the backend
- What I asked: Build the approved plan: Queue and Ticket models, queueController, queueRoutes and tests.
- What CodeZero did: Wrote the models, controller, routes and queue tests before the OpenRouter free daily limit ended.
- What I verified myself: Searched the controller for the three critical lines. $inc with { new: true } is used in postTicket (lines 185-186), and every owner function filters by owner: req.user.id. Ran npm test: 25 of 25 passed, including 20 parallel tickets getting unique numbers and user B getting 404 on user A's queue.
- Result: Backend accepted after my review.
- Note: After the free limit ended, I did the remaining work (UI, patient form fields, daily reset, open/close toggle) with another coding assistant and reviewed it myself.

## AI Development Experience

I used the Code0 (CodeZero) VS Code extension for three activities. The full log is in [docs/code0-log.md](docs/code0-log.md).

1. **Understanding the codebase:** I asked CodeZero to explain the structure and the auth flow. I opened the files it named and confirmed the explanation. It got the test folder path wrong and misread "queue with tokens" as a job queue, so I corrected the design myself.
2. **Planning the queue system:** CodeZero produced a plan. I found three mistakes (wrong owner filter, an off-by-one ticket number, ticket numbers in routes that don't need them) and had it revise the plan before approving.
3. **Backend implementation:** CodeZero wrote the models, controller and routes. I verified the atomic ticket numbering and the owner filters in the code and ran the tests (25/25 passing).

CodeZero's free daily request limit ended during the build, so I finished the remaining work with another coding assistant and reviewed it myself.