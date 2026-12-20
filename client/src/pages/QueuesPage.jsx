import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Plus,
  SkipForward,
  StepForward,
  Trash2,
} from 'lucide-react';
import { queueApi } from '../api/client';

function slugify(value) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function QueuesPage() {
  const [queues, setQueues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');

  const [busySlug, setBusySlug] = useState('');
  const [copiedSlug, setCopiedSlug] = useState('');

  const fetchQueues = useCallback(async () => {
    try {
      const data = await queueApi.listQueues();
      setQueues(data.queues || []);
      setError('');
    } catch (err) {
      setError(err.message || 'Failed to load queues');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchQueues();
    const timer = setInterval(fetchQueues, 5000);
    return () => clearInterval(timer);
  }, [fetchQueues]);

  const handleNameChange = (value) => {
    setName(value);
    if (!slugEdited) {
      setSlug(slugify(value));
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim() || !slug.trim()) {
      setFormError('Queue name and slug are required');
      return;
    }

    setCreating(true);
    try {
      await queueApi.createQueue({ name: name.trim(), slug: slug.trim() });
      setName('');
      setSlug('');
      setSlugEdited(false);
      await fetchQueues();
    } catch (err) {
      setFormError(err.message || 'Failed to create queue');
    } finally {
      setCreating(false);
    }
  };

  const runAction = async (queueSlug, action) => {
    setBusySlug(queueSlug);
    setError('');
    try {
      await action(queueSlug);
      await fetchQueues();
    } catch (err) {
      setError(err.message || 'Action failed');
    } finally {
      setBusySlug('');
    }
  };

  const copyLink = async (queueSlug) => {
    const url = `${window.location.origin}/q/${queueSlug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(queueSlug);
      setTimeout(() => setCopiedSlug(''), 1500);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts
    }
  };

  return (
    <main className="container">
      <div className="page-header">
        <h1 className="page-title">Your Queues</h1>
      </div>

      <section className="card queue-create-card">
        <h2 className="section-title">Create a Queue</h2>
        <form className="queue-create-form" onSubmit={handleCreate}>
          {formError && <div className="alert alert-error">{formError}</div>}

          <div className="form-row">
            <div className="field">
              <label htmlFor="queue-name">Queue name</label>
              <input
                id="queue-name"
                type="text"
                className="input"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Front Desk"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="queue-slug">Public slug</label>
              <input
                id="queue-slug"
                type="text"
                className="input"
                value={slug}
                onChange={(e) => {
                  setSlugEdited(true);
                  setSlug(e.target.value);
                }}
                placeholder="e.g. front-desk"
                required
              />
            </div>
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? <Loader2 size={16} className="spinner" /> : <Plus size={16} />}
              <span>{creating ? 'Creating...' : 'Create queue'}</span>
            </button>
          </div>
        </form>
      </section>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="state-box">
          <Loader2 size={28} className="spinner" />
          <p>Loading queues...</p>
        </div>
      ) : queues.length === 0 ? (
        <div className="state-box">
          <h3>No open queues</h3>
          <p>Create a queue above to share a public check-in link with your customers.</p>
        </div>
      ) : (
        <div className="queue-list">
          {queues.map((queue) => {
            const publicPath = `/q/${queue.slug}`;
            const publicUrl = `${window.location.origin}${publicPath}`;
            const isBusy = busySlug === queue.slug;
            const waitingList = queue.waitingList || [];
            const canDone = Boolean(queue.serving) || (queue.skippedCount || 0) > 0;

            return (
              <section key={queue.id || queue.slug} className="card queue-card">
                <div className="queue-card-header">
                  <div>
                    <h2 className="queue-card-title">{queue.name}</h2>
                    <div className="queue-link-row">
                      <a href={publicPath} target="_blank" rel="noreferrer" className="queue-public-link">
                        <span>{publicUrl}</span>
                        <ExternalLink size={13} />
                      </a>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => copyLink(queue.slug)}
                        title="Copy public link"
                      >
                        {copiedSlug === queue.slug ? <Check size={14} /> : <Copy size={14} />}
                        <span>{copiedSlug === queue.slug ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-danger-text"
                    disabled={isBusy}
                    onClick={() => runAction(queue.slug, queueApi.closeQueue)}
                  >
                    <Trash2 size={14} />
                    <span>Close</span>
                  </button>
                </div>

                <div className="queue-serving-bar">
                  <div className="stat-box queue-serving-box">
                    <span className="stat-label">Now Serving</span>
                    <span className="stat-value">
                      {queue.serving ? `#${queue.serving.number} (${queue.serving.customerName})` : 'None'}
                    </span>
                  </div>

                  <div className="queue-controls">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => runAction(queue.slug, queueApi.nextTicket)}
                    >
                      <StepForward size={15} />
                      <span>Next</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={isBusy || !queue.serving}
                      onClick={() => runAction(queue.slug, queueApi.skipTicket)}
                    >
                      <SkipForward size={15} />
                      <span>Skip</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={isBusy || !canDone}
                      onClick={() => runAction(queue.slug, queueApi.doneTicket)}
                    >
                      <Check size={15} />
                      <span>Done</span>
                    </button>
                  </div>
                </div>

                <div className="waiting-section">
                  <div className="waiting-header">
                    <span className="stat-label">Waiting List ({waitingList.length})</span>
                  </div>
                  {waitingList.length === 0 ? (
                    <p className="waiting-empty">No customers waiting.</p>
                  ) : (
                    <ul className="waiting-list">
                      {waitingList.map((ticket) => (
                        <li key={ticket.id || ticket.number} className="waiting-item">
                          <span className="waiting-number">#{ticket.number}</span>
                          <span className="waiting-name">{ticket.customerName}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
