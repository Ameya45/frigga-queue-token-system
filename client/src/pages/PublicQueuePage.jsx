import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Loader2, Ticket } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { queueApi } from '../api/client';

function getStorageKey(slug) {
  return `queue_token_${slug}`;
}

function readStoredToken(slug) {
  try {
    const raw = sessionStorage.getItem(getStorageKey(slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.number === 'number') {
      return parsed;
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

  const [customerName, setCustomerName] = useState('');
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

  const handleJoin = async (e) => {
    e.preventDefault();
    setSubmitError('');
    const trimmed = customerName.trim();
    if (!trimmed) {
      setSubmitError('Please enter your name');
      return;
    }

    setSubmitting(true);
    try {
      const data = await queueApi.takeTicket(slug, trimmed);
      const saved = {
        number: data.ticket.number,
        customerName: data.ticket.customerName,
      };
      sessionStorage.setItem(getStorageKey(slug), JSON.stringify(saved));
      setMyToken(saved);
      setCustomerName('');
      const updatedStatus = await queueApi.getPublicStatus(slug, saved.number);
      setStatus(updatedStatus);
    } catch (err) {
      setSubmitError(err.message || 'Failed to get token');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetToken = () => {
    sessionStorage.removeItem(getStorageKey(slug));
    setMyToken(null);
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

  const nowServingText = status?.serving !== null && status?.serving !== undefined ? `#${status.serving}` : 'None';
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
            <div className="token-name">{myToken.customerName}</div>

            {status?.ticketStatus === 'serving' && (
              <div className="alert alert-success" style={{ marginTop: '0.75rem' }}>
                It&apos;s your turn! You are now being served.
              </div>
            )}
            {status?.ticketStatus === 'done' && (
              <div className="alert alert-success" style={{ marginTop: '0.75rem' }}>
                <span>Your ticket has been marked as done.</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleResetToken}>
                  New token
                </button>
              </div>
            )}
            {status?.ticketStatus === 'skipped' && (
              <div className="alert alert-error" style={{ marginTop: '0.75rem' }}>
                <span>Your ticket was skipped.</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleResetToken}>
                  New token
                </button>
              </div>
            )}
          </div>
        ) : (
          <form className="form-stack" onSubmit={handleJoin}>
            {submitError && <div className="alert alert-error">{submitError}</div>}

            <div className="field">
              <label htmlFor="customer-name">Your name</label>
              <input
                id="customer-name"
                type="text"
                className="input"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Enter your name"
                required
              />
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
