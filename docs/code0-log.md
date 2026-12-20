## Task 1: Understanding the codebase
- What I asked: Explain structure, auth flow, request flow, and which files to change for a queue with tokens.
- What CodeZero said: Accurate structure, auth and request flow explanation.
- What I verified myself: Opened requireAuth and taskController and confirmed every query filters by req.user.id.
- What was wrong: It placed tests in server/src/tests (actual path is server/tests), and read "queue with tokens" as a job-queue claim/ack system instead of a customer waiting line.
- Result: Used the structure explanation, corrected the queue design myself.