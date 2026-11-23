// import { useState, useEffect, useRef } from 'react';
// import Header from '../components/Header';
// import {
//   getContactHistorySuggestions,
//   lookupCandidateContactInfo,
//   resetCandidateContactHistory,
//   deleteCandidateByPhone,
//   getSavedContactHistory,
//   deleteSavedContactHistory,
//   clearAllSavedContactHistory,
// } from '../utils/api';

// export default function ContactHistoryManager() {
//   // Input & Autocomplete State
//   const [phoneInput, setPhoneInput] = useState('');
//   const [selectedPhones, setSelectedPhones] = useState([]);
//   const [suggestions, setSuggestions] = useState([]);
//   const [isSuggesting, setIsSuggesting] = useState(false);
//   const [showSuggestions, setShowSuggestions] = useState(false);
//   const inputContainerRef = useRef(null);

//   // Results State
//   const [lookupResults, setLookupResults] = useState([]);
//   const [isLookingUp, setIsLookingUp] = useState(false);
//   const [isResetting, setIsResetting] = useState(false);
//   const [resettingPhone, setResettingPhone] = useState(null);
//   const [deletingPhone, setDeletingPhone] = useState(null);

//   // Saved History State
//   const [savedHistory, setSavedHistory] = useState([]);
//   const [historyLoading, setHistoryLoading] = useState(false);
//   const [historySearch, setHistorySearch] = useState('');

//   // Alerts & Notifications
//   const [alert, setAlert] = useState(null); // { type: 'success' | 'error' | 'info', message: '', details: null }

//   // Load Saved History on component mount
//   const loadHistory = async () => {
//     setHistoryLoading(true);
//     try {
//       const items = await getSavedContactHistory(100);
//       setSavedHistory(items);
//     } catch (err) {
//       console.error('Failed to load saved history:', err);
//     } finally {
//       setHistoryLoading(false);
//     }
//   };

//   useEffect(() => {
//     loadHistory();
//   }, []);

//   // Close autocomplete on click outside
//   useEffect(() => {
//     const handleClickOutside = (event) => {
//       if (inputContainerRef.current && !inputContainerRef.current.contains(event.target)) {
//         setShowSuggestions(false);
//       }
//     };
//     document.addEventListener('mousedown', handleClickOutside);
//     return () => document.removeEventListener('mousedown', handleClickOutside);
//   }, []);

//   // Autocomplete fetch on typing 2+ chars
//   useEffect(() => {
//     const trimmed = phoneInput.trim();
//     if (trimmed.length < 2) {
//       setSuggestions([]);
//       setShowSuggestions(false);
//       return;
//     }

//     const timer = setTimeout(async () => {
//       setIsSuggesting(true);
//       try {
//         const list = await getContactHistorySuggestions(trimmed, 10);
//         setSuggestions(list);
//         setShowSuggestions(list.length > 0);
//       } catch (err) {
//         console.error('Suggestion fetch error:', err);
//       } finally {
//         setIsSuggesting(false);
//       }
//     }, 200);

//     return () => clearTimeout(timer);
//   }, [phoneInput]);

//   // Helper to add phone numbers from text/paste/comma
//   const addPhones = (phonesToAdd) => {
//     const cleaned = phonesToAdd
//       .flatMap((p) => p.split(/[\s,;\n]+/))
//       .map((p) => p.trim())
//       .filter((p) => p.length > 0);

//     const merged = Array.from(new Set([...selectedPhones, ...cleaned]));
//     setSelectedPhones(merged);
//     setPhoneInput('');
//     setShowSuggestions(false);
//   };

//   const removePhone = (phoneToRemove) => {
//     setSelectedPhones(selectedPhones.filter((p) => p !== phoneToRemove));
//   };

//   const handleKeyDown = (e) => {
//     if (e.key === 'Enter' || e.key === ',') {
//       e.preventDefault();
//       if (phoneInput.trim()) {
//         addPhones([phoneInput]);
//       }
//     }
//   };

//   const handleSelectSuggestion = (item) => {
//     const target = item.raw_phone || item.phone;
//     addPhones([target]);
//   };

//   // Perform Candidate Contact Lookup
//   const handleLookup = async (phonesToQuery = selectedPhones) => {
//     let targets = phonesToQuery;
//     if (targets.length === 0 && phoneInput.trim()) {
//       targets = [phoneInput.trim()];
//       addPhones([phoneInput.trim()]);
//     }

//     if (targets.length === 0) {
//       setAlert({
//         type: 'error',
//         message: 'Please enter at least one phone number to look up.',
//       });
//       return;
//     }

//     setIsLookingUp(true);
//     setAlert(null);

//     try {
//       const data = await lookupCandidateContactInfo(targets);
//       setLookupResults(data);

//       const foundCount = data.filter((r) => r.found).length;
//       const notFoundCount = data.length - foundCount;

//       setAlert({
//         type: foundCount > 0 ? 'success' : 'info',
//         message: `Lookup completed: ${foundCount} candidate(s) found, ${notFoundCount} not found in database.`,
//       });

//       // Refresh saved history list
//       loadHistory();
//     } catch (err) {
//       setAlert({
//         type: 'error',
//         message: err.message || 'Failed to inspect candidate contact details.',
//       });
//     } finally {
//       setIsLookingUp(false);
//     }
//   };

//   // Reset Single Number
//   const handleResetSingle = async (phone) => {
//     if (!phone) return;
//     setResettingPhone(phone);
//     setAlert(null);

//     try {
//       const res = await resetCandidateContactHistory([phone]);
//       const resultItem = res.results?.[0];

//       if (resultItem?.found) {
//         if (resultItem?.status === 'ALREADY_RESET' || resultItem?.is_already_reset) {
//           setAlert({
//             type: 'info',
//             message: `Candidate '${resultItem.candidate_name || phone}' is already reset (0 contact logs, status is already 'NEW'). Ready for new outreach.`,
//           });
//         } else {
//           setAlert({
//             type: 'success',
//             message: `Successfully reset contact history for ${resultItem.candidate_name || phone}. Cleared ${resultItem.contacts_deleted} contact log(s) and set status back to 'NEW'.`,
//           });
//         }
//       } else {
//         setAlert({
//           type: 'error',
//           message: `Candidate not found in database for phone: ${phone}. No records were reset.`,
//         });
//       }

//       // Re-run lookup to refresh current table status
//       await handleLookup(selectedPhones.length > 0 ? selectedPhones : [phone]);
//       await loadHistory();
//     } catch (err) {
//       setAlert({
//         type: 'error',
//         message: err.message || `Failed to reset contact history for ${phone}.`,
//       });
//     } finally {
//       setResettingPhone(null);
//     }
//   };

//   // Permanently delete candidate from database
//   const handleDeleteCandidate = async (phone, candidateName) => {
//     if (!phone) return;
//     const displayName = candidateName ? `'${candidateName}' (${phone})` : phone;
//     if (!window.confirm(`Are you sure you want to permanently delete candidate ${displayName} from the database? This cannot be undone.`)) {
//       return;
//     }

//     setDeletingPhone(phone);
//     setAlert(null);

//     try {
//       const res = await deleteCandidateByPhone(phone);
//       setAlert({
//         type: 'info',
//         message: res.message || `Deleted candidate for ${phone} from database. Searching this number will now show 'Candidate Not Found'.`,
//       });

//       // Re-run lookup to show the updated 'Not Found' status
//       await handleLookup(selectedPhones.length > 0 ? selectedPhones : [phone]);
//       await loadHistory();
//     } catch (err) {
//       setAlert({
//         type: 'error',
//         message: err.message || `Failed to delete candidate ${phone}.`,
//       });
//     } finally {
//       setDeletingPhone(null);
//     }
//   };

//   // Reset All Selected Numbers
//   const handleResetAll = async () => {
//     let targets = selectedPhones;
//     if (targets.length === 0 && phoneInput.trim()) {
//       targets = [phoneInput.trim()];
//     }

//     if (targets.length === 0) {
//       setAlert({
//         type: 'error',
//         message: 'Please enter or select at least one phone number to reset.',
//       });
//       return;
//     }

//     setIsResetting(true);
//     setAlert(null);

//     try {
//       const res = await resetCandidateContactHistory(targets);
//       const summary = res.summary || {};

//       setAlert({
//         type: summary.total_found > 0 ? 'success' : 'info',
//         message: `Reset complete: Cleared ${summary.contacts_deleted || 0} contact log(s) across ${summary.total_found || 0} candidate(s). Status restored to 'NEW'.`,
//         details: res.results,
//       });

//       // Refresh view
//       await handleLookup(targets);
//       await loadHistory();
//     } catch (err) {
//       setAlert({
//         type: 'error',
//         message: err.message || 'Failed to reset contact history.',
//       });
//     } finally {
//       setIsResetting(false);
//     }
//   };

//   // Remove single phone from saved search history
//   const handleDeleteHistory = async (identifier, e) => {
//     e?.stopPropagation();
//     try {
//       await deleteSavedContactHistory(identifier);
//       setSavedHistory((prev) => prev.filter((h) => h.id !== identifier && h.phone !== identifier && h.raw_phone !== identifier));
//       setAlert({
//         type: 'info',
//         message: `Removed '${identifier}' from saved search history.`,
//       });
//     } catch (err) {
//       setAlert({
//         type: 'error',
//         message: err.message || 'Failed to remove number from history.',
//       });
//     }
//   };

//   // Clear all saved history
//   const handleClearAllHistory = async () => {
//     if (!window.confirm('Are you sure you want to clear your entire saved phone search history?')) {
//       return;
//     }

//     try {
//       await clearAllSavedContactHistory();
//       setSavedHistory([]);
//       setAlert({
//         type: 'info',
//         message: 'All saved phone search history has been cleared.',
//       });
//     } catch (err) {
//       setAlert({
//         type: 'error',
//         message: err.message || 'Failed to clear history.',
//       });
//     }
//   };

//   const filteredHistory = savedHistory.filter((item) => {
//     const q = historySearch.toLowerCase();
//     return (
//       (item.phone && item.phone.toLowerCase().includes(q)) ||
//       (item.raw_phone && item.raw_phone.toLowerCase().includes(q)) ||
//       (item.candidate_name && item.candidate_name.toLowerCase().includes(q))
//     );
//   });

//   return (
//     <div className="min-h-screen bg-slate-950 text-slate-100 pb-16">
//       <Header />

//       <main className="mx-auto max-w-7xl px-5 pt-8 sm:px-8">
//         {/* Title & Top Banner */}
//         <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
//           <div>
//             <div className="flex items-center gap-3">
//               <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 font-display text-lg font-bold text-white shadow-[0_0_20px_rgba(59,130,246,0.4)]">
//                 ↺
//               </span>
//               <div>
//                 <h1 className="text-3xl font-bold tracking-tight text-white">
//                   Contact History Manager
//                 </h1>
//                 <p className="text-sm text-slate-400 mt-0.5">
//                   Inspect candidate outreach records, reset recruitment lifecycle to NEW, and manage phone numbers.
//                 </p>
//               </div>
//             </div>
//           </div>

//           <div className="flex items-center gap-2">
//             <span className="rounded-full bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-slate-300 ring-1 ring-slate-700 flex items-center gap-2">
//               <span className="size-2 rounded-full bg-emerald-400 animate-pulse"></span>
//               {savedHistory.length} Saved in History
//             </span>
//           </div>
//         </div>

//         {/* Alert / Notification Banner */}
//         {alert && (
//           <div
//             className={`mb-6 flex items-start justify-between rounded-xl p-4 text-sm transition-all ${
//               alert.type === 'success'
//                 ? 'bg-emerald-950/60 border border-emerald-500/40 text-emerald-200'
//                 : alert.type === 'error'
//                 ? 'bg-rose-950/60 border border-rose-500/40 text-rose-200'
//                 : 'bg-blue-950/60 border border-blue-500/40 text-blue-200'
//             }`}
//           >
//             <div className="flex items-start gap-3">
//               <span className="text-lg">
//                 {alert.type === 'success' ? '✓' : alert.type === 'error' ? '⚠' : 'ℹ'}
//               </span>
//               <div>
//                 <p className="font-semibold">{alert.message}</p>
//                 {alert.details && alert.details.length > 0 && (
//                   <ul className="mt-2 space-y-1 text-xs opacity-90">
//                     {alert.details.map((d, i) => (
//                       <li key={i} className="flex items-center gap-2">
//                         <span className={d.found ? 'text-emerald-300' : 'text-rose-300'}>
//                           {d.found ? '•' : '✕'}
//                         </span>
//                         <span className="font-mono">{d.phone}:</span> {d.message}
//                       </li>
//                     ))}
//                   </ul>
//                 )}
//               </div>
//             </div>
//             <button
//               onClick={() => setAlert(null)}
//               className="text-slate-400 hover:text-white ml-4 text-lg font-bold"
//             >
//               ×
//             </button>
//           </div>
//         )}

//         <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
//           {/* Main Work Area: Input & Results (2 columns) */}
//           <div className="lg:col-span-2 space-y-6">
//             {/* Input Card */}
//             <div className="glass-dark rounded-2xl p-6 border border-slate-800 shadow-xl">
//               <div className="flex items-center justify-between mb-4">
//                 <label className="text-sm font-semibold text-slate-200 flex items-center gap-2">
//                   <span>Enter Phone Number(s)</span>
//                   <span className="text-xs text-slate-400 font-normal">
//                     (Separated by comma, space, or Enter)
//                   </span>
//                 </label>
//                 {selectedPhones.length > 0 && (
//                   <button
//                     onClick={() => setSelectedPhones([])}
//                     className="text-xs text-slate-400 hover:text-rose-400 transition-colors"
//                   >
//                     Clear All ({selectedPhones.length})
//                   </button>
//                 )}
//               </div>

//               {/* Tag / Chip Box + Input with Autocomplete */}
//               <div
//                 ref={inputContainerRef}
//                 className="relative min-h-[56px] rounded-xl bg-slate-900/80 border border-slate-700/80 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 p-2.5 transition-all"
//               >
//                 <div className="flex flex-wrap items-center gap-2">
//                   {selectedPhones.map((phone) => (
//                     <span
//                       key={phone}
//                       className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900/40 border border-blue-500/40 px-2.5 py-1 text-xs font-medium text-blue-200"
//                     >
//                       <span className="font-mono">{phone}</span>
//                       <button
//                         type="button"
//                         onClick={() => removePhone(phone)}
//                         className="hover:text-white text-blue-300 font-bold ml-0.5"
//                       >
//                         ×
//                       </button>
//                     </span>
//                   ))}

//                   <input
//                     type="text"
//                     value={phoneInput}
//                     onChange={(e) => setPhoneInput(e.target.value)}
//                     onKeyDown={handleKeyDown}
//                     onFocus={() => {
//                       if (suggestions.length > 0) setShowSuggestions(true);
//                     }}
//                     placeholder={
//                       selectedPhones.length === 0
//                         ? "e.g. 7439717970, 9679186577, +919836771886..."
//                         : "Type to add another..."
//                     }
//                     className="flex-1 min-w-[200px] bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none px-2 py-1"
//                   />

//                   {isSuggesting && (
//                     <span className="size-3.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin shrink-0 mr-2"></span>
//                   )}
//                 </div>

//                 {/* Autocomplete Dropdown */}
//                 {showSuggestions && suggestions.length > 0 && (
//                   <div className="absolute left-0 right-0 top-full mt-2 z-30 max-h-64 overflow-y-auto rounded-xl bg-slate-900 border border-slate-700 shadow-2xl divide-y divide-slate-800">
//                     <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 bg-slate-950/60 uppercase tracking-wider flex justify-between">
//                       <span>Matching Numbers & Candidates</span>
//                       <span>{suggestions.length} match(es)</span>
//                     </div>
//                     {suggestions.map((item, idx) => (
//                       <div
//                         key={idx}
//                         onMouseDown={() => handleSelectSuggestion(item)}
//                         className="flex items-center justify-between px-3 py-2.5 hover:bg-slate-800/80 cursor-pointer transition-colors"
//                       >
//                         <div className="flex items-center gap-2.5">
//                           <span className="grid size-6 place-items-center rounded bg-slate-800 text-[11px] text-slate-300 font-mono">
//                             📞
//                           </span>
//                           <div>
//                             <div className="text-sm font-medium text-white font-mono">
//                               {item.raw_phone || item.phone}
//                             </div>
//                             {item.name && (
//                               <div className="text-xs text-slate-400">{item.name}</div>
//                             )}
//                           </div>
//                         </div>

//                         <div className="flex items-center gap-2">
//                           {item.source === 'history' ? (
//                             <span className="rounded-full bg-blue-950 px-2 py-0.5 text-[10px] font-semibold text-blue-300 border border-blue-800">
//                               History {item.reset_count > 0 ? `(Reset ${item.reset_count}x)` : ''}
//                             </span>
//                           ) : (
//                             <span className="rounded-full bg-emerald-950 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 border border-emerald-800">
//                               Candidate DB
//                             </span>
//                           )}
//                           <span className="text-xs text-blue-400 font-bold">+ Add</span>
//                         </div>
//                       </div>
//                     ))}
//                   </div>
//                 )}
//               </div>

//               {/* Action Buttons */}
//               <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-2">
//                 <div className="flex items-center gap-2">
//                   <button
//                     type="button"
//                     onClick={() => {
//                       if (phoneInput.trim()) {
//                         addPhones([phoneInput]);
//                       }
//                     }}
//                     disabled={!phoneInput.trim()}
//                     className="rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 ring-1 ring-slate-700 transition-all"
//                   >
//                     + Add Number
//                   </button>
//                   <span className="text-xs text-slate-500">
//                     {selectedPhones.length} number(s) selected
//                   </span>
//                 </div>

//                 <div className="flex items-center gap-3">
//                   <button
//                     type="button"
//                     onClick={() => handleLookup()}
//                     disabled={isLookingUp || (selectedPhones.length === 0 && !phoneInput.trim())}
//                     className="rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-4 py-2 text-xs font-bold text-white ring-1 ring-slate-700 shadow-sm transition-all flex items-center gap-2"
//                   >
//                     {isLookingUp ? (
//                       <>
//                         <span className="inline-block size-3 rounded-full border-2 border-slate-300 border-t-transparent animate-spin"></span>
//                         Checking...
//                       </>
//                     ) : (
//                       <>
//                         <span>🔍</span>
//                         <span>Check Details</span>
//                       </>
//                     )}
//                   </button>

//                   <button
//                     type="button"
//                     onClick={handleResetAll}
//                     disabled={isResetting || (selectedPhones.length === 0 && !phoneInput.trim())}
//                     className="rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-40 px-5 py-2 text-xs font-bold text-white shadow-[0_0_15px_rgba(59,130,246,0.4)] transition-all flex items-center gap-2"
//                   >
//                     {isResetting ? (
//                       <>
//                         <span className="inline-block size-3 rounded-full border-2 border-white border-t-transparent animate-spin"></span>
//                         Resetting...
//                       </>
//                     ) : (
//                       <>
//                         <span>↺</span>
//                         <span>Reset Contact History</span>
//                       </>
//                     )}
//                   </button>
//                 </div>
//               </div>
//             </div>

//             {/* Results Area */}
//             <div>
//               <div className="flex items-center justify-between mb-4">
//                 <h2 className="text-lg font-bold text-white flex items-center gap-2">
//                   <span>Candidate Details & Status</span>
//                   {lookupResults.length > 0 && (
//                     <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
//                       {lookupResults.length} Checked
//                     </span>
//                   )}
//                 </h2>
//               </div>

//               {lookupResults.length === 0 ? (
//                 <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/30 p-12 text-center">
//                   <div className="grid size-12 place-items-center rounded-2xl bg-slate-800/80 mx-auto mb-3 text-slate-400 text-xl">
//                     📞
//                   </div>
//                   <h3 className="text-sm font-semibold text-slate-300">
//                     No numbers inspected yet
//                   </h3>
//                   <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
//                     Enter one or multiple phone numbers above and click "Check Details" or "Reset Contact History" to view candidate records and status.
//                   </p>
//                 </div>
//               ) : (
//                 <div className="space-y-4">
//                   {lookupResults.map((result, idx) => (
//                     <div
//                       key={idx}
//                       className={`rounded-2xl p-5 border transition-all ${
//                         result.found
//                           ? 'glass-dark border-slate-800 hover:border-slate-700'
//                           : 'bg-rose-950/20 border-rose-900/40 hover:border-rose-800/60'
//                       }`}
//                     >
//                       <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
//                         {/* Left: Phone & Candidate Info */}
//                         <div className="flex items-start gap-3.5">
//                           <span
//                             className={`grid size-10 place-items-center rounded-xl text-base font-bold shrink-0 ${
//                               result.found
//                                 ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-[0_0_12px_rgba(16,185,129,0.3)]'
//                                 : 'bg-rose-900/50 text-rose-300 border border-rose-700/60'
//                             }`}
//                           >
//                             {result.found ? '👤' : '✕'}
//                           </span>

//                           <div>
//                             <div className="flex items-center gap-2 flex-wrap">
//                               <span className="text-base font-bold text-white font-mono">
//                                 {result.phone}
//                               </span>

//                               {result.found ? (
//                                 <span className="rounded-full bg-emerald-950 border border-emerald-800 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
//                                   Candidate Found
//                                 </span>
//                               ) : (
//                                 <span className="rounded-full bg-rose-950 border border-rose-800 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
//                                   Candidate Not Found
//                                 </span>
//                               )}

//                               {result.found && result.is_already_reset && (
//                                 <span className="rounded-full bg-blue-950 border border-blue-800 px-2.5 py-0.5 text-[11px] font-semibold text-blue-300">
//                                   ✓ Already Reset (0 Contacts, NEW)
//                                 </span>
//                               )}

//                               {result.total_contacts_count > 0 && (
//                                 <span className="rounded-full bg-amber-950/80 border border-amber-800/60 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
//                                   {result.total_contacts_count} Contact Log(s)
//                                 </span>
//                               )}
//                             </div>

//                             {result.found && result.candidate ? (
//                               <div className="mt-2 space-y-1">
//                                 <div className="text-sm font-semibold text-slate-200">
//                                   {result.candidate.name}
//                                   {result.candidate.email && (
//                                     <span className="text-xs font-normal text-slate-400 ml-2">
//                                       • {result.candidate.email}
//                                     </span>
//                                   )}
//                                 </div>
//                                 <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
//                                   {result.candidate.current_role && (
//                                     <span>Role: <strong className="text-slate-300">{result.candidate.current_role}</strong></span>
//                                   )}
//                                   {result.candidate.current_company && (
//                                     <span>Company: <strong className="text-slate-300">{result.candidate.current_company}</strong></span>
//                                   )}
//                                   {result.candidate.total_experience_years !== null && (
//                                     <span>Exp: <strong className="text-slate-300">{result.candidate.total_experience_years} yrs</strong></span>
//                                   )}
//                                 </div>
//                               </div>
//                             ) : (
//                               <p className="text-xs text-rose-300/90 mt-1">
//                                 {result.message}
//                               </p>
//                             )}
//                           </div>
//                         </div>

//                         {/* Right: Actions */}
//                         <div className="flex items-center gap-2 sm:self-center">
//                           {result.found ? (
//                             <>
//                               <button
//                                 type="button"
//                                 onClick={() => handleResetSingle(result.phone)}
//                                 disabled={resettingPhone === result.phone || deletingPhone === result.phone}
//                                 className="rounded-xl bg-slate-800 hover:bg-slate-700 hover:text-white px-3 py-2 text-xs font-bold text-slate-200 ring-1 ring-slate-700 transition-all flex items-center gap-1.5"
//                                 title="Clear WhatsApp outreach logs and reset recruitment status to NEW"
//                               >
//                                 {resettingPhone === result.phone ? (
//                                   <>
//                                     <span className="inline-block size-3 rounded-full border-2 border-slate-300 border-t-transparent animate-spin"></span>
//                                     Resetting...
//                                   </>
//                                 ) : result.is_already_reset ? (
//                                   <>
//                                     <span className="text-blue-400">✓</span>
//                                     <span>Already Reset</span>
//                                   </>
//                                 ) : (
//                                   <>
//                                     <span>↺</span>
//                                     <span>Reset History</span>
//                                   </>
//                                 )}
//                               </button>

//                               <button
//                                 type="button"
//                                 onClick={() => handleDeleteCandidate(result.phone, result.candidate?.name)}
//                                 disabled={deletingPhone === result.phone || resettingPhone === result.phone}
//                                 className="rounded-xl bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/60 hover:border-rose-600 text-rose-300 hover:text-white px-3 py-2 text-xs font-bold transition-all flex items-center gap-1.5"
//                                 title="Permanently delete candidate profile from database"
//                               >
//                                 {deletingPhone === result.phone ? (
//                                   <>
//                                     <span className="inline-block size-3 rounded-full border-2 border-rose-300 border-t-transparent animate-spin"></span>
//                                     Deleting...
//                                   </>
//                                 ) : (
//                                   <>
//                                     <span>🗑</span>
//                                     <span>Delete Candidate</span>
//                                   </>
//                                 )}
//                               </button>
//                             </>
//                           ) : (
//                             <div className="flex items-center gap-2">
//                               <button
//                                 type="button"
//                                 onClick={() => handleDeleteHistory(result.phone)}
//                                 className="rounded-xl bg-rose-950/30 hover:bg-rose-900/50 border border-rose-800/50 text-rose-300 hover:text-white px-2.5 py-1.5 text-xs transition-all flex items-center gap-1"
//                                 title="Remove from saved phone history"
//                               >
//                                 <span>🗑</span>
//                                 <span>Remove from History</span>
//                               </button>
//                               <button
//                                 type="button"
//                                 onClick={() => removePhone(result.phone)}
//                                 className="rounded-xl bg-slate-800/60 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 transition-all"
//                               >
//                                 Dismiss
//                               </button>
//                             </div>
//                           )}
//                         </div>
//                       </div>

//                       {/* Associated Jobs breakdown if candidate is found */}
//                       {result.found && result.jobs && result.jobs.length > 0 && (
//                         <div className="mt-4 pt-4 border-t border-slate-800/80">
//                           <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
//                             Associated Job Applications ({result.jobs.length})
//                           </div>
//                           <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
//                             {result.jobs.map((job, jIdx) => (
//                               <div
//                                 key={jIdx}
//                                 className="rounded-xl bg-slate-900/60 border border-slate-800 p-2.5 flex items-center justify-between text-xs"
//                               >
//                                 <div>
//                                   <div className="font-semibold text-slate-200">
//                                     {job.job_title}
//                                   </div>
//                                   <div className="text-[11px] text-slate-500">
//                                     Req: {job.requisition_id || 'N/A'} • Contacts: {job.contact_count}
//                                   </div>
//                                 </div>
//                                 <span
//                                   className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
//                                     job.recruitment_status === 'NEW'
//                                       ? 'bg-blue-950 text-blue-300 border border-blue-800'
//                                       : job.recruitment_status === 'CONTACTED'
//                                       ? 'bg-amber-950 text-amber-300 border border-amber-800'
//                                       : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
//                                   }`}
//                                 >
//                                   {job.recruitment_status}
//                                 </span>
//                               </div>
//                             ))}
//                           </div>
//                         </div>
//                       )}
//                     </div>
//                   ))}
//                 </div>
//               )}
//             </div>
//           </div>

//           {/* Right Sidebar: Saved Search History (1 column) */}
//           <div className="space-y-6">
//             <div className="glass-dark rounded-2xl p-6 border border-slate-800 shadow-xl">
//               <div className="flex items-center justify-between mb-4">
//                 <div>
//                   <h3 className="text-base font-bold text-white flex items-center gap-2">
//                     <span>Saved Phone History</span>
//                     <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-400 font-mono">
//                       {savedHistory.length}
//                     </span>
//                   </h3>
//                   <p className="text-xs text-slate-400 mt-0.5">
//                     Previously entered and reset numbers
//                   </p>
//                 </div>

//                 {savedHistory.length > 0 && (
//                   <button
//                     onClick={handleClearAllHistory}
//                     className="text-xs text-slate-400 hover:text-rose-400 transition-colors"
//                     title="Clear all search history"
//                   >
//                     Clear All
//                   </button>
//                 )}
//               </div>

//               {/* History Search / Filter */}
//               {savedHistory.length > 5 && (
//                 <div className="mb-3">
//                   <input
//                     type="text"
//                     value={historySearch}
//                     onChange={(e) => setHistorySearch(e.target.value)}
//                     placeholder="Filter saved numbers..."
//                     className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
//                   />
//                 </div>
//               )}

//               {historyLoading ? (
//                 <div className="py-8 text-center text-xs text-slate-400">
//                   <span className="inline-block size-4 rounded-full border-2 border-slate-400 border-t-transparent animate-spin mb-2"></span>
//                   <div>Loading history...</div>
//                 </div>
//               ) : filteredHistory.length === 0 ? (
//                 <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
//                   {historySearch ? 'No matching phone numbers.' : 'No saved phone history yet.'}
//                 </div>
//               ) : (
//                 <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
//                   {filteredHistory.map((item) => (
//                     <div
//                       key={item.id}
//                       onClick={() => addPhones([item.raw_phone || item.phone])}
//                       className="group flex items-center justify-between rounded-xl bg-slate-900/60 hover:bg-slate-800/80 border border-slate-800/90 p-3 text-xs cursor-pointer transition-all"
//                     >
//                       <div className="flex-1 min-w-0 mr-2">
//                         <div className="flex items-center gap-2">
//                           <span className="font-mono font-semibold text-slate-200 truncate">
//                             {item.raw_phone || item.phone}
//                           </span>
//                           {item.reset_count > 0 && (
//                             <span className="rounded-full bg-blue-950/80 px-1.5 py-0.2 text-[10px] font-semibold text-blue-300 border border-blue-900">
//                               ↺ {item.reset_count}
//                             </span>
//                           )}
//                         </div>

//                         {item.candidate_name && (
//                           <div className="text-[11px] text-slate-400 truncate mt-0.5">
//                             {item.candidate_name}
//                           </div>
//                         )}

//                         <div className="text-[10px] text-slate-500 mt-1 flex items-center gap-1.5">
//                           <span
//                             className={`size-1.5 rounded-full ${
//                               item.last_status === 'RESET_SUCCESS' || item.last_status === 'ALREADY_RESET'
//                                 ? 'bg-blue-400'
//                                 : item.last_status === 'FOUND'
//                                 ? 'bg-emerald-400'
//                                 : 'bg-rose-400'
//                             }`}
//                           ></span>
//                           <span>
//                             {item.last_status === 'ALREADY_RESET'
//                               ? 'ALREADY RESET'
//                               : item.last_status === 'RESET_SUCCESS'
//                               ? 'RESET'
//                               : (item.last_status || 'ENTERED')}
//                           </span>
//                         </div>
//                       </div>

//                       <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
//                         <button
//                           type="button"
//                           onClick={(e) => handleDeleteHistory(item.id || item.phone, e)}
//                           title="Remove from history"
//                           className="rounded-lg p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-700/50 transition-colors"
//                         >
//                           🗑
//                         </button>
//                       </div>
//                     </div>
//                   ))}
//                 </div>
//               )}
//             </div>

//             {/* Quick Tips Card */}
//             <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-slate-950 border border-slate-800 p-5 text-xs text-slate-400 space-y-2.5">
//               <div className="font-bold text-slate-300 flex items-center gap-1.5">
//                 <span>💡</span>
//                 <span>Reset vs Delete</span>
//               </div>
//               <p>
//                 <strong className="text-blue-300">↺ Reset History:</strong> Clears messages in <code className="text-slate-300">candidate_contacts</code> and sets status back to <code className="text-blue-300">NEW</code> so the WhatsApp outreach agent can message the candidate again. Candidate record remains in the database.
//               </p>
//               <p>
//                 <strong className="text-rose-300">🗑 Delete Candidate:</strong> Permanently deletes the candidate record from the database. Any future search for this phone will show <code className="text-rose-300">Candidate Not Found</code>.
//               </p>
//             </div>
//           </div>
//         </div>
//       </main>
//     </div>
//   );
// }
import { useState, useEffect, useRef } from 'react';
import Header from '../components/Header';
import {
  getContactHistorySuggestions,
  lookupCandidateContactInfo,
  resetCandidateContactHistory,
  deleteCandidateByPhone,
  getSavedContactHistory,
  deleteSavedContactHistory,
  clearAllSavedContactHistory,
} from '../utils/api';

export default function ContactHistoryManager() {
  // Input & Autocomplete State
  const [phoneInput, setPhoneInput] = useState('');
  const [selectedPhones, setSelectedPhones] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const inputContainerRef = useRef(null);

  // Results State
  const [lookupResults, setLookupResults] = useState([]);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resettingPhone, setResettingPhone] = useState(null);
  const [deletingPhone, setDeletingPhone] = useState(null);

  // Password Protected Action Modal State
  const [passwordModal, setPasswordModal] = useState({
    isOpen: false,
    actionType: null, // 'RESET_SINGLE' | 'RESET_ALL' | 'DELETE_CANDIDATE'
    phone: null,
    candidateName: null,
    targets: [],
  });
  const [actionPassword, setActionPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [isSubmittingPassword, setIsSubmittingPassword] = useState(false);

  // Saved History State
  const [savedHistory, setSavedHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState('');

  // Alerts & Notifications
  const [alert, setAlert] = useState(null); // { type: 'success' | 'error' | 'info', message: '', details: null }

  // Load Saved History on component mount
  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const items = await getSavedContactHistory(100);
      setSavedHistory(items);
    } catch (err) {
      console.error('Failed to load saved history:', err);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  // Close autocomplete on click outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (inputContainerRef.current && !inputContainerRef.current.contains(event.target)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Autocomplete fetch on typing 2+ chars
  useEffect(() => {
    const trimmed = phoneInput.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSuggesting(true);
      try {
        const list = await getContactHistorySuggestions(trimmed, 10);
        setSuggestions(list);
        setShowSuggestions(list.length > 0);
      } catch (err) {
        console.error('Suggestion fetch error:', err);
      } finally {
        setIsSuggesting(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [phoneInput]);

  // Helper to add phone numbers from text/paste/comma
  const addPhones = (phonesToAdd) => {
    const cleaned = phonesToAdd
      .flatMap((p) => p.split(/[\s,;\n]+/))
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    const merged = Array.from(new Set([...selectedPhones, ...cleaned]));
    setSelectedPhones(merged);
    setPhoneInput('');
    setShowSuggestions(false);
  };

  const removePhone = (phoneToRemove) => {
    setSelectedPhones(selectedPhones.filter((p) => p !== phoneToRemove));
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (phoneInput.trim()) {
        addPhones([phoneInput]);
      }
    }
  };

  const handleSelectSuggestion = (item) => {
    const target = item.raw_phone || item.phone;
    addPhones([target]);
  };

  // Perform Candidate Contact Lookup
  const handleLookup = async (phonesToQuery = selectedPhones) => {
    let targets = phonesToQuery;
    if (targets.length === 0 && phoneInput.trim()) {
      targets = [phoneInput.trim()];
      addPhones([phoneInput.trim()]);
    }

    if (targets.length === 0) {
      setAlert({
        type: 'error',
        message: 'Please enter at least one phone number to look up.',
      });
      return;
    }

    setIsLookingUp(true);
    setAlert(null);

    try {
      const data = await lookupCandidateContactInfo(targets);
      setLookupResults(data);

      const foundCount = data.filter((r) => r.found).length;
      const notFoundCount = data.length - foundCount;

      setAlert({
        type: foundCount > 0 ? 'success' : 'info',
        message: `Lookup completed: ${foundCount} candidate(s) found, ${notFoundCount} not found in database.`,
      });

      // Refresh saved history list
      loadHistory();
    } catch (err) {
      setAlert({
        type: 'error',
        message: err.message || 'Failed to inspect candidate contact details.',
      });
    } finally {
      setIsLookingUp(false);
    }
  };

  // Trigger Reset for Single Number - Opens Password Modal
  const handleResetSingle = (phone, candidateName = null) => {
    if (!phone) return;
    setPasswordModal({
      isOpen: true,
      actionType: 'RESET_SINGLE',
      phone,
      candidateName,
      targets: [phone],
    });
    setActionPassword('');
    setPasswordError('');
  };

  // Trigger Permanently Delete Candidate - Opens Password Modal
  const handleDeleteCandidate = (phone, candidateName) => {
    if (!phone) return;
    setPasswordModal({
      isOpen: true,
      actionType: 'DELETE_CANDIDATE',
      phone,
      candidateName,
      targets: [phone],
    });
    setActionPassword('');
    setPasswordError('');
  };

  // Trigger Reset for All Selected Numbers - Opens Password Modal
  const handleResetAll = () => {
    let targets = selectedPhones;
    if (targets.length === 0 && phoneInput.trim()) {
      targets = [phoneInput.trim()];
    }

    if (targets.length === 0) {
      setAlert({
        type: 'error',
        message: 'Please enter or select at least one phone number to reset.',
      });
      return;
    }

    setPasswordModal({
      isOpen: true,
      actionType: 'RESET_ALL',
      phone: null,
      candidateName: null,
      targets,
    });
    setActionPassword('');
    setPasswordError('');
  };

  // Execute Password Protected Operation
  const handlePasswordModalConfirm = async (e) => {
    e?.preventDefault();
    if (!actionPassword.trim()) {
      setPasswordError('Please enter the password to confirm.');
      return;
    }

    setIsSubmittingPassword(true);
    setPasswordError('');

    try {
      if (passwordModal.actionType === 'RESET_SINGLE') {
        const phone = passwordModal.phone;
        setResettingPhone(phone);
        setAlert(null);

        const res = await resetCandidateContactHistory([phone], false, actionPassword.trim());
        const resultItem = res.results?.[0];

        if (resultItem?.found) {
          if (resultItem?.status === 'ALREADY_RESET' || resultItem?.is_already_reset) {
            setAlert({
              type: 'info',
              message: `Candidate '${resultItem.candidate_name || phone}' is already reset (0 contact logs, status is already 'NEW'). Ready for new outreach.`,
            });
          } else {
            setAlert({
              type: 'success',
              message: `Successfully reset contact history for ${resultItem.candidate_name || phone}. Cleared ${resultItem.contacts_deleted} contact log(s) and set status back to 'NEW'.`,
            });
          }
        } else {
          setAlert({
            type: 'error',
            message: `Candidate not found in database for phone: ${phone}. No records were reset.`,
          });
        }

        setPasswordModal({ isOpen: false, actionType: null, phone: null, candidateName: null, targets: [] });
        setActionPassword('');
        await handleLookup(selectedPhones.length > 0 ? selectedPhones : [phone]);
        await loadHistory();
      } else if (passwordModal.actionType === 'RESET_ALL') {
        const targets = passwordModal.targets;
        setIsResetting(true);
        setAlert(null);

        const res = await resetCandidateContactHistory(targets, false, actionPassword.trim());
        const summary = res.summary || {};

        setAlert({
          type: summary.total_found > 0 ? 'success' : 'info',
          message: `Reset complete: Cleared ${summary.contacts_deleted || 0} contact log(s) across ${summary.total_found || 0} candidate(s). Status restored to 'NEW'.`,
          details: res.results,
        });

        setPasswordModal({ isOpen: false, actionType: null, phone: null, candidateName: null, targets: [] });
        setActionPassword('');
        await handleLookup(targets);
        await loadHistory();
      } else if (passwordModal.actionType === 'DELETE_CANDIDATE') {
        const phone = passwordModal.phone;
        setDeletingPhone(phone);
        setAlert(null);

        const res = await deleteCandidateByPhone(phone, actionPassword.trim());
        setAlert({
          type: 'info',
          message: res.message || `Deleted candidate for ${phone} from database. Searching this number will now show 'Candidate Not Found'.`,
        });

        setPasswordModal({ isOpen: false, actionType: null, phone: null, candidateName: null, targets: [] });
        setActionPassword('');
        await handleLookup(selectedPhones.length > 0 ? selectedPhones : [phone]);
        await loadHistory();
      }
    } catch (err) {
      setPasswordError(err.message || 'Operation failed. Please verify password.');
    } finally {
      setIsSubmittingPassword(false);
      setResettingPhone(null);
      setIsResetting(false);
      setDeletingPhone(null);
    }
  };

  // Remove single phone from saved search history
  const handleDeleteHistory = async (identifier, e) => {
    e?.stopPropagation();
    try {
      await deleteSavedContactHistory(identifier);
      setSavedHistory((prev) => prev.filter((h) => h.id !== identifier && h.phone !== identifier && h.raw_phone !== identifier));
      setAlert({
        type: 'info',
        message: `Removed '${identifier}' from saved search history.`,
      });
    } catch (err) {
      setAlert({
        type: 'error',
        message: err.message || 'Failed to remove number from history.',
      });
    }
  };

  // Clear all saved history
  const handleClearAllHistory = async () => {
    if (!window.confirm('Are you sure you want to clear your entire saved phone search history?')) {
      return;
    }

    try {
      await clearAllSavedContactHistory();
      setSavedHistory([]);
      setAlert({
        type: 'info',
        message: 'All saved phone search history has been cleared.',
      });
    } catch (err) {
      setAlert({
        type: 'error',
        message: err.message || 'Failed to clear history.',
      });
    }
  };

  const filteredHistory = savedHistory.filter((item) => {
    const q = historySearch.toLowerCase();
    return (
      (item.phone && item.phone.toLowerCase().includes(q)) ||
      (item.raw_phone && item.raw_phone.toLowerCase().includes(q)) ||
      (item.candidate_name && item.candidate_name.toLowerCase().includes(q))
    );
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-16">
      <Header />

      <main className="mx-auto max-w-7xl px-5 pt-8 sm:px-8">
        {/* Title & Top Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 font-display text-lg font-bold text-white shadow-[0_0_20px_rgba(59,130,246,0.4)]">
                ↺
              </span>
              <div>
                <h1 className="text-3xl font-bold tracking-tight text-white">
                  Contact History Manager
                </h1>
                <p className="text-sm text-slate-400 mt-0.5">
                  Inspect candidate outreach records, reset recruitment lifecycle to NEW, and manage phone numbers.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-full bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-slate-300 ring-1 ring-slate-700 flex items-center gap-2">
              <span className="size-2 rounded-full bg-emerald-400 animate-pulse"></span>
              {savedHistory.length} Saved in History
            </span>
          </div>
        </div>

        {/* Alert / Notification Banner */}
        {alert && (
          <div
            className={`mb-6 flex items-start justify-between rounded-xl p-4 text-sm transition-all ${
              alert.type === 'success'
                ? 'bg-emerald-950/60 border border-emerald-500/40 text-emerald-200'
                : alert.type === 'error'
                ? 'bg-rose-950/60 border border-rose-500/40 text-rose-200'
                : 'bg-blue-950/60 border border-blue-500/40 text-blue-200'
            }`}
          >
            <div className="flex items-start gap-3">
              <span className="text-lg">
                {alert.type === 'success' ? '✓' : alert.type === 'error' ? '⚠' : 'ℹ'}
              </span>
              <div>
                <p className="font-semibold">{alert.message}</p>
                {alert.details && alert.details.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs opacity-90">
                    {alert.details.map((d, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span className={d.found ? 'text-emerald-300' : 'text-rose-300'}>
                          {d.found ? '•' : '✕'}
                        </span>
                        <span className="font-mono">{d.phone}:</span> {d.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <button
              onClick={() => setAlert(null)}
              className="text-slate-400 hover:text-white ml-4 text-lg font-bold"
            >
              ×
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Work Area: Input & Results (2 columns) */}
          <div className="lg:col-span-2 space-y-6">
            {/* Input Card */}
            <div className="glass-dark rounded-2xl p-6 border border-slate-800 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <label className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <span>Enter Phone Number(s)</span>
                  <span className="text-xs text-slate-400 font-normal">
                    (Separated by comma, space, or Enter)
                  </span>
                </label>
                {selectedPhones.length > 0 && (
                  <button
                    onClick={() => setSelectedPhones([])}
                    className="text-xs text-slate-400 hover:text-rose-400 transition-colors"
                  >
                    Clear All ({selectedPhones.length})
                  </button>
                )}
              </div>

              {/* Tag / Chip Box + Input with Autocomplete */}
              <div
                ref={inputContainerRef}
                className="relative min-h-[56px] rounded-xl bg-slate-900/80 border border-slate-700/80 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 p-2.5 transition-all"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {selectedPhones.map((phone) => (
                    <span
                      key={phone}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900/40 border border-blue-500/40 px-2.5 py-1 text-xs font-medium text-blue-200"
                    >
                      <span className="font-mono">{phone}</span>
                      <button
                        type="button"
                        onClick={() => removePhone(phone)}
                        className="hover:text-white text-blue-300 font-bold ml-0.5"
                      >
                        ×
                      </button>
                    </span>
                  ))}

                  <input
                    type="text"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onFocus={() => {
                      if (suggestions.length > 0) setShowSuggestions(true);
                    }}
                    placeholder={
                      selectedPhones.length === 0
                        ? "e.g. 7439717970, 9679186577, +919836771886..."
                        : "Type to add another..."
                    }
                    className="flex-1 min-w-[200px] bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none px-2 py-1"
                  />

                  {isSuggesting && (
                    <span className="size-3.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin shrink-0 mr-2"></span>
                  )}
                </div>

                {/* Autocomplete Dropdown */}
                {showSuggestions && suggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-2 z-30 max-h-64 overflow-y-auto rounded-xl bg-slate-900 border border-slate-700 shadow-2xl divide-y divide-slate-800">
                    <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 bg-slate-950/60 uppercase tracking-wider flex justify-between">
                      <span>Matching Numbers & Candidates</span>
                      <span>{suggestions.length} match(es)</span>
                    </div>
                    {suggestions.map((item, idx) => (
                      <div
                        key={idx}
                        onMouseDown={() => handleSelectSuggestion(item)}
                        className="flex items-center justify-between px-3 py-2.5 hover:bg-slate-800/80 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="grid size-6 place-items-center rounded bg-slate-800 text-[11px] text-slate-300 font-mono">
                            📞
                          </span>
                          <div>
                            <div className="text-sm font-medium text-white font-mono">
                              {item.raw_phone || item.phone}
                            </div>
                            {item.name && (
                              <div className="text-xs text-slate-400">{item.name}</div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {item.source === 'history' ? (
                            <span className="rounded-full bg-blue-950 px-2 py-0.5 text-[10px] font-semibold text-blue-300 border border-blue-800">
                              History {item.reset_count > 0 ? `(Reset ${item.reset_count}x)` : ''}
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-950 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 border border-emerald-800">
                              Candidate DB
                            </span>
                          )}
                          <span className="text-xs text-blue-400 font-bold">+ Add</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (phoneInput.trim()) {
                        addPhones([phoneInput]);
                      }
                    }}
                    disabled={!phoneInput.trim()}
                    className="rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 ring-1 ring-slate-700 transition-all"
                  >
                    + Add Number
                  </button>
                  <span className="text-xs text-slate-500">
                    {selectedPhones.length} number(s) selected
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleLookup()}
                    disabled={isLookingUp || (selectedPhones.length === 0 && !phoneInput.trim())}
                    className="rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-4 py-2 text-xs font-bold text-white ring-1 ring-slate-700 shadow-sm transition-all flex items-center gap-2"
                  >
                    {isLookingUp ? (
                      <>
                        <span className="inline-block size-3 rounded-full border-2 border-slate-300 border-t-transparent animate-spin"></span>
                        Checking...
                      </>
                    ) : (
                      <>
                        <span>🔍</span>
                        <span>Check Details</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleResetAll}
                    disabled={isResetting || (selectedPhones.length === 0 && !phoneInput.trim())}
                    className="rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-40 px-5 py-2 text-xs font-bold text-white shadow-[0_0_15px_rgba(59,130,246,0.4)] transition-all flex items-center gap-2"
                  >
                    {isResetting ? (
                      <>
                        <span className="inline-block size-3 rounded-full border-2 border-white border-t-transparent animate-spin"></span>
                        Resetting...
                      </>
                    ) : (
                      <>
                        <span>↺</span>
                        <span>Reset Contact History</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Results Area */}
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <span>Candidate Details & Status</span>
                  {lookupResults.length > 0 && (
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                      {lookupResults.length} Checked
                    </span>
                  )}
                </h2>
              </div>

              {lookupResults.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/30 p-12 text-center">
                  <div className="grid size-12 place-items-center rounded-2xl bg-slate-800/80 mx-auto mb-3 text-slate-400 text-xl">
                    📞
                  </div>
                  <h3 className="text-sm font-semibold text-slate-300">
                    No numbers inspected yet
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    Enter one or multiple phone numbers above and click "Check Details" or "Reset Contact History" to view candidate records and status.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {lookupResults.map((result, idx) => (
                    <div
                      key={idx}
                      className={`rounded-2xl p-5 border transition-all ${
                        result.found
                          ? 'glass-dark border-slate-800 hover:border-slate-700'
                          : 'bg-rose-950/20 border-rose-900/40 hover:border-rose-800/60'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                        {/* Left: Phone & Candidate Info */}
                        <div className="flex items-start gap-3.5">
                          <span
                            className={`grid size-10 place-items-center rounded-xl text-base font-bold shrink-0 ${
                              result.found
                                ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-[0_0_12px_rgba(16,185,129,0.3)]'
                                : 'bg-rose-900/50 text-rose-300 border border-rose-700/60'
                            }`}
                          >
                            {result.found ? '👤' : '✕'}
                          </span>

                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-base font-bold text-white font-mono">
                                {result.phone}
                              </span>

                              {result.found ? (
                                <span className="rounded-full bg-emerald-950 border border-emerald-800 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                                  Candidate Found
                                </span>
                              ) : (
                                <span className="rounded-full bg-rose-950 border border-rose-800 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
                                  Candidate Not Found
                                </span>
                              )}

                              {result.found && result.is_already_reset && (
                                <span className="rounded-full bg-blue-950 border border-blue-800 px-2.5 py-0.5 text-[11px] font-semibold text-blue-300">
                                  ✓ Already Reset (0 Contacts, NEW)
                                </span>
                              )}

                              {result.total_contacts_count > 0 && (
                                <span className="rounded-full bg-amber-950/80 border border-amber-800/60 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                                  {result.total_contacts_count} Contact Log(s)
                                </span>
                              )}
                            </div>

                            {result.found && result.candidate ? (
                              <div className="mt-2 space-y-1">
                                <div className="text-sm font-semibold text-slate-200">
                                  {result.candidate.name}
                                  {result.candidate.email && (
                                    <span className="text-xs font-normal text-slate-400 ml-2">
                                      • {result.candidate.email}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                                  {result.candidate.current_role && (
                                    <span>Role: <strong className="text-slate-300">{result.candidate.current_role}</strong></span>
                                  )}
                                  {result.candidate.current_company && (
                                    <span>Company: <strong className="text-slate-300">{result.candidate.current_company}</strong></span>
                                  )}
                                  {result.candidate.total_experience_years !== null && (
                                    <span>Exp: <strong className="text-slate-300">{result.candidate.total_experience_years} yrs</strong></span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <p className="text-xs text-rose-300/90 mt-1">
                                {result.message}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Right: Actions */}
                        <div className="flex items-center gap-2 sm:self-center">
                          {result.found ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleResetSingle(result.phone, result.candidate?.name)}
                                disabled={resettingPhone === result.phone || deletingPhone === result.phone}
                                className="rounded-xl bg-slate-800 hover:bg-slate-700 hover:text-white px-3 py-2 text-xs font-bold text-slate-200 ring-1 ring-slate-700 transition-all flex items-center gap-1.5"
                                title="Clear WhatsApp outreach logs and reset recruitment status to NEW"
                              >
                                {resettingPhone === result.phone ? (
                                  <>
                                    <span className="inline-block size-3 rounded-full border-2 border-slate-300 border-t-transparent animate-spin"></span>
                                    Resetting...
                                  </>
                                ) : result.is_already_reset ? (
                                  <>
                                    <span className="text-blue-400">✓</span>
                                    <span>Already Reset</span>
                                  </>
                                ) : (
                                  <>
                                    <span>↺</span>
                                    <span>Reset History</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDeleteCandidate(result.phone, result.candidate?.name)}
                                disabled={deletingPhone === result.phone || resettingPhone === result.phone}
                                className="rounded-xl bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/60 hover:border-rose-600 text-rose-300 hover:text-white px-3 py-2 text-xs font-bold transition-all flex items-center gap-1.5"
                                title="Permanently delete candidate profile from database"
                              >
                                {deletingPhone === result.phone ? (
                                  <>
                                    <span className="inline-block size-3 rounded-full border-2 border-rose-300 border-t-transparent animate-spin"></span>
                                    Deleting...
                                  </>
                                ) : (
                                  <>
                                    <span>🗑</span>
                                    <span>Delete Candidate</span>
                                  </>
                                )}
                              </button>
                            </>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDeleteHistory(result.phone)}
                                className="rounded-xl bg-rose-950/30 hover:bg-rose-900/50 border border-rose-800/50 text-rose-300 hover:text-white px-2.5 py-1.5 text-xs transition-all flex items-center gap-1"
                                title="Remove from saved phone history"
                              >
                                <span>🗑</span>
                                <span>Remove from History</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => removePhone(result.phone)}
                                className="rounded-xl bg-slate-800/60 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 transition-all"
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Associated Jobs breakdown if candidate is found */}
                      {result.found && result.jobs && result.jobs.length > 0 && (
                        <div className="mt-4 pt-4 border-t border-slate-800/80">
                          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
                            Associated Job Applications ({result.jobs.length})
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {result.jobs.map((job, jIdx) => (
                              <div
                                key={jIdx}
                                className="rounded-xl bg-slate-900/60 border border-slate-800 p-2.5 flex items-center justify-between text-xs"
                              >
                                <div>
                                  <div className="font-semibold text-slate-200">
                                    {job.job_title}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    Req: {job.requisition_id || 'N/A'} • Contacts: {job.contact_count}
                                  </div>
                                </div>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                    job.recruitment_status === 'NEW'
                                      ? 'bg-blue-950 text-blue-300 border border-blue-800'
                                      : job.recruitment_status === 'CONTACTED'
                                      ? 'bg-amber-950 text-amber-300 border border-amber-800'
                                      : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                  }`}
                                >
                                  {job.recruitment_status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Sidebar: Saved Search History (1 column) */}
          <div className="space-y-6">
            <div className="glass-dark rounded-2xl p-6 border border-slate-800 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <span>Saved Phone History</span>
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-400 font-mono">
                      {savedHistory.length}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Previously entered and reset numbers
                  </p>
                </div>

                {savedHistory.length > 0 && (
                  <button
                    onClick={handleClearAllHistory}
                    className="text-xs text-slate-400 hover:text-rose-400 transition-colors"
                    title="Clear all search history"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {/* History Search / Filter */}
              {savedHistory.length > 5 && (
                <div className="mb-3">
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Filter saved numbers..."
                    className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              {historyLoading ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  <span className="inline-block size-4 rounded-full border-2 border-slate-400 border-t-transparent animate-spin mb-2"></span>
                  <div>Loading history...</div>
                </div>
              ) : filteredHistory.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                  {historySearch ? 'No matching phone numbers.' : 'No saved phone history yet.'}
                </div>
              ) : (
                <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                  {filteredHistory.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => addPhones([item.raw_phone || item.phone])}
                      className="group flex items-center justify-between rounded-xl bg-slate-900/60 hover:bg-slate-800/80 border border-slate-800/90 p-3 text-xs cursor-pointer transition-all"
                    >
                      <div className="flex-1 min-w-0 mr-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-200 truncate">
                            {item.raw_phone || item.phone}
                          </span>
                          {item.reset_count > 0 && (
                            <span className="rounded-full bg-blue-950/80 px-1.5 py-0.2 text-[10px] font-semibold text-blue-300 border border-blue-900">
                              ↺ {item.reset_count}
                            </span>
                          )}
                        </div>

                        {item.candidate_name && (
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            {item.candidate_name}
                          </div>
                        )}

                        <div className="text-[10px] text-slate-500 mt-1 flex items-center gap-1.5">
                          <span
                            className={`size-1.5 rounded-full ${
                              item.last_status === 'RESET_SUCCESS' || item.last_status === 'ALREADY_RESET'
                                ? 'bg-blue-400'
                                : item.last_status === 'FOUND'
                                ? 'bg-emerald-400'
                                : 'bg-rose-400'
                            }`}
                          ></span>
                          <span>
                            {item.last_status === 'ALREADY_RESET'
                              ? 'ALREADY RESET'
                              : item.last_status === 'RESET_SUCCESS'
                              ? 'RESET'
                              : (item.last_status || 'ENTERED')}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => handleDeleteHistory(item.id || item.phone, e)}
                          title="Remove from history"
                          className="rounded-lg p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-700/50 transition-colors"
                        >
                          🗑
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Tips Card */}
            <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-slate-950 border border-slate-800 p-5 text-xs text-slate-400 space-y-2.5">
              <div className="font-bold text-slate-300 flex items-center gap-1.5">
                <span>💡</span>
                <span>Reset vs Delete</span>
              </div>
              <p>
                <strong className="text-blue-300">↺ Reset History:</strong> Clears messages in <code className="text-slate-300">candidate_contacts</code> and sets status back to <code className="text-blue-300">NEW</code> so the WhatsApp outreach agent can message the candidate again. Candidate record remains in the database.
              </p>
              <p>
                <strong className="text-rose-300">🗑 Delete Candidate:</strong> Permanently deletes the candidate record from the database. Any future search for this phone will show <code className="text-rose-300">Candidate Not Found</code>.
              </p>
            </div>
          </div>
        </div>

        {/* Password Protected Action Modal */}
        {passwordModal.isOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fade-in">
            <div className="relative w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700/80 shadow-[0_0_50px_rgba(0,0,0,0.8)] p-6 sm:p-7 space-y-5">
              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex size-10 items-center justify-center rounded-xl text-lg font-bold ${
                      passwordModal.actionType === 'DELETE_CANDIDATE'
                        ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                        : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                    }`}
                  >
                    {passwordModal.actionType === 'DELETE_CANDIDATE' ? '🗑' : '🔒'}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">
                      {passwordModal.actionType === 'DELETE_CANDIDATE'
                        ? 'Confirm Candidate Deletion'
                        : passwordModal.actionType === 'RESET_ALL'
                        ? 'Confirm Reset All History'
                        : 'Confirm History Reset'}
                    </h3>
                    <p className="text-xs text-slate-400">
                      Administrator password required
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPasswordModal({ isOpen: false, actionType: null, phone: null, candidateName: null, targets: [] })}
                  disabled={isSubmittingPassword}
                  className="text-slate-400 hover:text-white text-lg p-1 transition-colors"
                >
                  ✕
                </button>
              </div>

              {/* Target Description */}
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3.5 text-xs text-slate-300 space-y-1.5">
                <div className="text-slate-400 uppercase tracking-wider font-semibold text-[10px]">
                  Target Details
                </div>
                {passwordModal.actionType === 'RESET_ALL' ? (
                  <div>
                    Resetting contact history for{' '}
                    <span className="font-bold text-blue-400">
                      {passwordModal.targets.length} number(s)
                    </span>
                    . Outreach status will be restored to <code className="text-blue-300">NEW</code>.
                  </div>
                ) : (
                  <div>
                    {passwordModal.candidateName && (
                      <div className="font-medium text-white text-sm">
                        {passwordModal.candidateName}
                      </div>
                    )}
                    <div className="font-mono text-slate-300">
                      Phone: <span className="text-emerald-400 font-bold">{passwordModal.phone}</span>
                    </div>
                    {passwordModal.actionType === 'DELETE_CANDIDATE' ? (
                      <p className="text-rose-400 text-[11px] pt-1">
                        ⚠️ Warning: This will permanently delete the candidate record from the database.
                      </p>
                    ) : (
                      <p className="text-blue-400 text-[11px] pt-1">
                        Outreach logs will be cleared and candidate lifecycle restored to NEW.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Password Form */}
              <form onSubmit={handlePasswordModalConfirm} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Admin Password
                  </label>
                  <input
                    type="password"
                    autoFocus
                    required
                    placeholder="Enter admin password..."
                    value={actionPassword}
                    onChange={(e) => {
                      setActionPassword(e.target.value);
                      setPasswordError('');
                    }}
                    disabled={isSubmittingPassword}
                    className="w-full rounded-xl bg-slate-950/90 border border-slate-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 px-4 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition-all"
                  />
                </div>

                {passwordError && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-2.5 text-xs text-rose-300 flex items-center gap-2">
                    <span>⚠️</span>
                    <span>{passwordError}</span>
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setPasswordModal({ isOpen: false, actionType: null, phone: null, candidateName: null, targets: [] })}
                    disabled={isSubmittingPassword}
                    className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingPassword || !actionPassword.trim()}
                    className={`rounded-xl px-5 py-2 text-xs font-bold text-white transition-all flex items-center gap-2 disabled:opacity-50 ${
                      passwordModal.actionType === 'DELETE_CANDIDATE'
                        ? 'bg-rose-600 hover:bg-rose-500 shadow-[0_0_15px_rgba(225,29,72,0.4)]'
                        : 'bg-blue-600 hover:bg-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.4)]'
                    }`}
                  >
                    {isSubmittingPassword ? (
                      <>
                        <span className="inline-block size-3 rounded-full border-2 border-white border-t-transparent animate-spin"></span>
                        Verifying...
                      </>
                    ) : (
                      <>
                        <span>{passwordModal.actionType === 'DELETE_CANDIDATE' ? 'Delete Candidate' : 'Confirm Reset'}</span>
                        <span>→</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

