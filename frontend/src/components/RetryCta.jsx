import { useState } from 'react';
import { retryCtaMessage } from '../utils/api';

// "Retry sending" in the box of a failed interview-link message. Asks for confirmation, then
// sends only that message again. onRetried gets the new outcome, whether it worked or not.
export default function RetryCta({ candidate, onRetried }) {
  const [step, setStep] = useState('idle'); // idle | confirm | sending
  const [error, setError] = useState('');

  // Someone else is already retrying
  if (step !== 'sending' && candidate.cta_result?.status === 'SENDING') return null;

  const handleSend = async () => {
    setStep('sending');
    setError('');
    try {
      const result = await retryCtaMessage(candidate.job_candidate_id);
      if (!result.sent) setError('The message could not be sent again. See the reason above.');
      onRetried(result);
    } catch (err) {
      setError(err.message || 'Failed to send the interview link.');
    }
    setStep('idle');
  };

  return (
    <div className="mt-3 border-t border-slate-800 pt-3">
      {error && <p role="alert" className="mb-2 text-red-400">{error}</p>}
      {step === 'idle' ? (
        <button
          type="button"
          onClick={() => setStep('confirm')}
          className="w-full rounded-lg bg-brand px-3 py-2 text-xs font-bold text-white hover:bg-brand/90 transition-all"
        >
          Retry sending
        </button>
      ) : (
        <>
          <p className="break-words leading-relaxed text-slate-200">
            Send the interview scheduling link to <span className="font-bold text-white">{candidate.name}</span> ({candidate.phone}) on WhatsApp again?
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => setStep('idle')}
              disabled={step === 'sending'}
              className="flex-1 rounded-lg bg-slate-800 px-3 py-2 text-xs font-bold text-slate-300 ring-1 ring-slate-700 hover:text-white disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={step === 'sending'}
              className="flex-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {step === 'sending' ? 'Sending…' : 'Yes, send'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
