import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Loader2, Ticket } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { queueApi } from '../api/client';

const TOKEN_EXPIRY_MS = 60 * 1000;

function getStorageKey(slug) {
  return `queue_token_${slug}`;
}

function readStoredToken(slug) {
  try {
    const raw = sessionStorage.getItem(getStorageKey(slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.number === 'number' && typeof parsed.firstName === 'string') {
      if (typeof parsed.expiresAt === 'number' && Date.now() >= parsed.expiresAt) {
        sessionStorage.removeItem(getStorageKey(slug));
        return null;
      }
      return {
        number: parsed.number,
        firstName: parsed.firstName,
        ...(typeof parsed.expiresAt === 'number' ? { expiresAt: parsed.expiresAt } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function PublicQueuePage() {
  const { slug } = useParams();
  const [myToken, setMyToken] = useState(() => readStoredToken(slug));
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [age, setAge] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    setMyToken(readStoredToken(slug));
  }, [slug]);

  const fetchStatus = useCallback(async () => {
    try {
      const data = await queueApi.getPublicStatus(slug, myToken?.number ?? null);
      setStatus(data);
      setError('');
    } catch (err) {
      setError(err.message || 'Queue not found');
    } finally {
      setLoading(false);
    }
  }, [slug, myToken?.number]);

  useEffect(() => {
    setLoading(true);
    fetchStatus();
    const timer = setInterval(fetchStatus, 5000);
    return () => clearInterval(timer);
  }, [fetchStatus]);

  useEffect(() => {
    if (!myToken) return undefined;
    const ticketStatus = status?.ticketStatus;

    if (ticketStatus === 'done' || ticketStatus === 'skipped') {
      const expiresAt =
        typeof myToken.expiresAt === 'number' ? myToken.expiresAt : Date.now() + TOKEN_EXPIRY_MS;

      if (typeof myToken.expiresAt !== 'number') {
        const updated = { number: myToken.number, firstName: myToken.firstName, expiresAt };
        sessionStorage.setItem(getStorageKey(slug), JSON.stringify(updated));
        setMyToken(updated);
      }

      const remaining = Math.max(0, expiresAt - Date.now());
      const timer = setTimeout(() => {
        sessionStorage.removeItem(getStorageKey(slug));
      }, remaining);
      return () => clearTimeout(timer);
    }

    if ((ticketStatus === 'waiting' || ticketStatus === 'serving') && typeof myToken.expiresAt === 'number') {
      const updated = { number: myToken.number, firstName: myToken.firstName };
      sessionStorage.setItem(getStorageKey(slug), JSON.stringify(updated));
      setMyToken(updated);
    }

    return undefined;
  }, [slug, myToken, status?.ticketStatus]);

  const handleJoin = async (e) => {
    e.preventDefault();
    setSubmitError('');

    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanPhone = phone.trim();
    const parsedAge = age.trim() === '' ? NaN : Number(age.trim());

    if (!cleanFirst || cleanFirst.length > 50) {
      setSubmitError('First name is required (max 50 characters)');
      return;
    }
    if (!cleanLast || cleanLast.length > 50) {
      setSubmitError('Last name is required (max 50 characters)');
      return;
    }
    if (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120) {
      setSubmitError('Age must be an integer between 0 and 120');
      return;
    }
    if (!/^\d{10}$/.test(cleanPhone)) {
      setSubmitError('Phone must be exactly 10 digits');
      return;
    }

    setSubmitting(true);
    try {
      const data = await queueApi.takeTicket(slug, {
        firstName: cleanFirst,
        lastName: cleanLast,
        age: parsedAge,
        phone: cleanPhone,
      });
      const saved = {
        number: data.ticket.number,
        firstName: data.ticket.firstName,
      };
      sessionStorage.setItem(getStorageKey(slug), JSON.stringify(saved));
      setMyToken(saved);
      setFirstName('');
      setLastName('');
      setAge('');
      setPhone('');
      const updatedStatus = await queueApi.getPublicStatus(slug, saved.number);
      setStatus(updatedStatus);
    } catch (err) {
      setSubmitError(err.message || 'Failed to get token');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !status) {
    return (
      <div className="ticket-page-wrapper">
        <div className="ticket-sheet" style={{ padding: '2rem', textAlign: 'center' }}>
          <Loader2 size={26} className="spinner" />
          <p style={{ margin: '0.6rem 0 0', color: 'var(--text-muted)' }}>Loading queue...</p>
        </div>
      </div>
    );
  }

  if (error && !status) {
    return (
      <div className="ticket-page-wrapper">
        <div className="ticket-sheet" style={{ padding: '1.75rem 1.25rem', textAlign: 'center' }}>
          <AlertCircle size={30} style={{ color: 'var(--danger)' }} />
          <h1 className="ticket-clinic-name" style={{ marginTop: '0.5rem' }}>
            Queue unavailable
          </h1>
          <p className="auth-subtitle">{error}</p>
        </div>
      </div>
    );
  }

  if (status?.isOpen === false) {
    return (
      <div className="ticket-page-wrapper">
        <main className="ticket-sheet">
          <header className="ticket-header">
            <div className="ticket-clinic-mark">
              docket<span className="brand-dot">.</span>
            </div>
            <h1 className="ticket-clinic-name">{status.name}</h1>
          </header>

          <div className="ticket-form-body">
            <div className="alert alert-error">The queue is closed</div>
          </div>
        </main>
      </div>
    );
  }

  const nowServingText =
    status?.serving !== null && status?.serving !== undefined ? `#${status.serving}` : '—';
  const peopleAhead =
    myToken && typeof status?.ahead === 'number' ? status.ahead : status?.waiting ?? 0;
  const aheadLabel = myToken
    ? `${peopleAhead} ${peopleAhead === 1 ? 'person' : 'people'} ahead of you`
    : `${peopleAhead} ${peopleAhead === 1 ? 'person' : 'people'} waiting`;

  return (
    <div className="ticket-page-wrapper">
      <main className="ticket-sheet">
        <header className="ticket-header">
          <div className="ticket-clinic-mark">
            docket<span className="brand-dot">.</span>
          </div>
          <h1 className="ticket-clinic-name">{status?.name}</h1>
        </header>

        <section className="board-section" aria-live="polite">
          <div className="board-label">Now serving</div>
          <div className="board-number">{nowServingText}</div>
          <p className="board-ahead-line">{aheadLabel}</p>
        </section>

        <hr className="ticket-tear-line" />

        {myToken ? (
          <section className="ticket-stub">
            <div className="ticket-stub-kicker">Your token</div>
            <div className="ticket-stub-number">#{myToken.number}</div>
            <div className="ticket-stub-name">{myToken.firstName}</div>

            {status?.ticketStatus === 'serving' && (
              <div className="ticket-stub-status is-serving">
                It&apos;s your turn! You are now being served.
              </div>
            )}
            {status?.ticketStatus === 'done' && (
              <div className="ticket-stub-status is-done">
                Thank you, your visit is complete.
              </div>
            )}
            {status?.ticketStatus === 'skipped' && (
              <div className="ticket-stub-status is-skipped">
                You were skipped. Please speak to the clinic staff.
              </div>
            )}
          </section>
        ) : (
          <form className="ticket-form-body form-stack" onSubmit={handleJoin}>
            {submitError && <div className="alert alert-error">{submitError}</div>}

            <div className="field">
              <label htmlFor="patient-first-name">First name</label>
              <input
                id="patient-first-name"
                type="text"
                className="input"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="First name"
                maxLength={50}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="patient-last-name">Last name</label>
              <input
                id="patient-last-name"
                type="text"
                className="input"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Last name"
                maxLength={50}
                required
              />
            </div>

            <div className="form-row">
              <div className="field">
                <label htmlFor="patient-age">Age</label>
                <input
                  id="patient-age"
                  type="number"
                  className="input"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="0–120"
                  min={0}
                  max={120}
                  step={1}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="patient-phone">Phone (10 digits)</label>
                <input
                  id="patient-phone"
                  type="tel"
                  className="input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10 digits"
                  maxLength={10}
                  pattern="\d{10}"
                  required
                />
              </div>
            </div>

            <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
              {submitting ? <Loader2 size={16} className="spinner" /> : <Ticket size={16} />}
              <span>{submitting ? 'Getting token...' : 'Get token'}</span>
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
