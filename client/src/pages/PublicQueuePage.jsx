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
      <div className="auth-wrapper">
        <div className="state-box">
          <Loader2 size={28} className="spinner" />
          <p>Loading queue...</p>
        </div>
      </div>
    );
  }

  if (error && !status) {
    return (
      <div className="auth-wrapper">
        <div className="card auth-card" style={{ textAlign: 'center' }}>
          <AlertCircle size={32} style={{ color: 'var(--danger)' }} />
          <h1 className="auth-title" style={{ marginTop: '0.5rem' }}>
            Queue unavailable
          </h1>
          <p className="auth-subtitle">{error}</p>
        </div>
      </div>
    );
  }

  if (status?.isOpen === false) {
    return (
      <div className="auth-wrapper">
        <div className="card public-queue-card">
          <div className="auth-brand">
            <span className="brand-wordmark">
              docket<span className="brand-dot">.</span>
            </span>
          </div>

          <div className="auth-header">
            <h1 className="auth-title">{status.name}</h1>
            <p className="auth-subtitle">Live queue status (updates every 5 seconds)</p>
          </div>

          <div className="alert alert-error">The queue is closed</div>
        </div>
      </div>
    );
  }

  const nowServingText =
    status?.serving !== null && status?.serving !== undefined ? `#${status.serving}` : 'None';
  const peopleAhead =
    myToken && typeof status?.ahead === 'number' ? status.ahead : status?.waiting ?? 0;

  return (
    <div className="auth-wrapper">
      <div className="card public-queue-card">
        <div className="auth-brand">
          <span className="brand-wordmark">
            docket<span className="brand-dot">.</span>
          </span>
        </div>

        <div className="auth-header">
          <h1 className="auth-title">{status?.name}</h1>
          <p className="auth-subtitle">Live queue status (updates every 5 seconds)</p>
        </div>

        <div className="public-stats-grid">
          <div className="stat-box">
            <span className="stat-label">Now serving</span>
            <span className="stat-value">{nowServingText}</span>
          </div>

          <div className="stat-box">
            <span className="stat-label">{myToken ? 'People ahead of you' : 'Waiting'}</span>
            <span className="stat-value">{peopleAhead}</span>
          </div>
        </div>

        {myToken ? (
          <div className="token-card">
            <div className="token-label">Your token number</div>
            <div className="token-number">#{myToken.number}</div>
            <div className="token-name">{myToken.firstName}</div>

            {status?.ticketStatus === 'serving' && (
              <div className="alert alert-success" style={{ marginTop: '0.75rem' }}>
                It&apos;s your turn! You are now being served.
              </div>
            )}
            {status?.ticketStatus === 'done' && (
              <div className="alert alert-success" style={{ marginTop: '0.75rem' }}>
                Thank you, your visit is complete.
              </div>
            )}
            {status?.ticketStatus === 'skipped' && (
              <div className="alert alert-error" style={{ marginTop: '0.75rem' }}>
                You were skipped. Please speak to the clinic staff.
              </div>
            )}
          </div>
        ) : (
          <form className="form-stack" onSubmit={handleJoin}>
            {submitError && <div className="alert alert-error">{submitError}</div>}

            <div className="form-row">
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
                  placeholder="0 - 120"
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
                  placeholder="10-digit phone"
                  maxLength={10}
                  pattern="\d{10}"
                  required
                />
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? <Loader2 size={16} className="spinner" /> : <Ticket size={16} />}
              <span>{submitting ? 'Getting token...' : 'Get token'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
