import { useRef, useState, type FormEvent } from 'react';
import { joinCart, type CartParticipant } from '../../services/cart';
import type { CartDetails } from '../../types/cart';

export type JoinedParticipant = CartParticipant;

type JoinCartDialogProps = {
  cart: CartDetails;
  onClose: () => void;
  onJoined: (cartId: number, participant: JoinedParticipant) => void;
};

export function JoinCartDialog({ cart, onClose, onJoined }: JoinCartDialogProps) {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  async function submitJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const contribution = Number(amount);
    if (!Number.isFinite(contribution) || contribution <= 0 || contribution > 99999999.99) {
      setError('Enter a contribution greater than $0 and no more than $99,999,999.99.');
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      const participant = await joinCart(Number(cart.id), contribution.toFixed(2));
      onJoined(Number(cart.id), participant);
      onClose();
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : 'Could not join or rejoin this cart.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="join-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <section className="join-dialog" role="dialog" aria-modal="true" aria-labelledby="join-dialog-title">
        <h2 id="join-dialog-title">Join {cart.store}</h2>
        <p>Enter your contribution. If you have joined before, this will reactivate your participation.</p>
        <form onSubmit={submitJoin}>
          <label htmlFor="join-contribution">Your contribution ($)</label>
          <input id="join-contribution" type="number" min="0.01" max="99999999.99" step="0.01" required
            value={amount} onChange={(event) => setAmount(event.target.value)} />
          {error && <p role="alert">{error}</p>}
          <div className="join-dialog-actions">
            <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
            <button type="submit" disabled={saving}>{saving ? 'Joining…' : 'Confirm join'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

export default JoinCartDialog;
