// const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api").replace(/\/+$/, "");
// /*
//   Your backend requires X-User-Id for:
//   - creating a job
//   - screening a job
//   - fetching candidates

//   For now we read it from sessionStorage.
//   Later we can connect this to your login properly.
// */
// const getUserId = () => {
//   return sessionStorage.getItem("userId");
// };

// const getHeaders = () => {
//   const token = sessionStorage.getItem("accessToken");

//   return token
//     ? {
//         "Authorization": `Bearer ${token}`,
//       }
//     : {};
// };

// const getErrorMessage = async (response, fallback) => {
//   try {
//     const data = await response.json();

//     if (typeof data === "string") {
//       return data;
//     }

//     return (
//       data?.detail ||
//       data?.message ||
//       data?.error ||
//       fallback
//     );
//   } catch {
//     return fallback;
//   }
// };





// // --------------------------------------------------
// // GET USER JOBS
// // --------------------------------------------------

// export const getUserJobs = async () => {
  
//   const response = await fetch(
//     `${API_BASE_URL}/user/jobs`,
//     {
//       method: "GET",
//       headers: getHeaders(),
//     }
//   );

//   if (!response.ok) {
//     throw new Error(
//       await getErrorMessage(
//         response,
//         "Failed to fetch jobs."
//       )
//     );
//   }

//   return response.json();
// };


// // --------------------------------------------------
// // GET CANDIDATES FOR JOB
// // --------------------------------------------------

// export const getJobCandidates = async (jobId) => {
//   const response = await fetch(
//     `${API_BASE_URL}/user/jobs/${jobId}/candidates`,
//     {
//       method: "GET",
//       headers: getHeaders(),
//     }
//   );

//   if (!response.ok) {
//     throw new Error(
//       await getErrorMessage(
//         response,
//         "Failed to fetch candidates."
//       )
//     );
//   }

//   return response.json();
// };



// // --------------------------------------------------
// // GET USER DASHBOARD
// // --------------------------------------------------

// export const getUserDashboard = async () => {
//   const response = await fetch(
//     `${API_BASE_URL}/user/dashboard`,
//     {
//       method: "GET",
//       headers: getHeaders(),
//     }
//   );

//   if (!response.ok) {
//     throw new Error(
//       await getErrorMessage(
//         response,
//         "Failed to fetch dashboard data."
//       )
//     );
//   }

//   return response.json();
// };

// export const markCandidateContacted = async (jobId, candidateId) => {
//   const res = await fetch(`${API_BASE_URL}/user/jobs/${jobId}/candidates/${candidateId}/contact`, {
//     method: 'POST',
//     headers: getHeaders()
//   });
//   if (!res.ok) throw new Error('Failed to mark contacted');
//   return await res.json();
// };

// export const getAllCandidates = async () => {
//   const res = await fetch(`${API_BASE_URL}/user/candidates`, {
//     headers: getHeaders()
//   });
//   if (!res.ok) throw new Error('Failed to fetch candidates');
//   return await res.json();
// };

// export const getOutreachData = async (candidateId = null) => {
//   const url = candidateId
//     ? `${API_BASE_URL}/user/outreach?candidate_id=${encodeURIComponent(candidateId)}`
//     : `${API_BASE_URL}/user/outreach`;
//   const res = await fetch(url, {
//     headers: getHeaders()
//   });
//   if (!res.ok) throw new Error('Failed to fetch outreach data');
//   return await res.json();
// };

// export const updateCandidateStatus = async (jobId, candidateId, status, targetPhone = null) => {
//   const res = await fetch(`${API_BASE_URL}/user/jobs/${jobId}/candidates/${candidateId}/status`, {
//     method: 'POST',
//     headers: {
//       ...getHeaders(),
//       "Content-Type": "application/json",
//     },
//     body: JSON.stringify({ status, target_phone: targetPhone })
//   });
//   if (!res.ok) throw new Error('Failed to update candidate status');
//   return await res.json();
// };

// export const bulkUpdateCandidateStatus = async (jobId, candidateIds, status = 'CONTACTED', targetPhone = null) => {
//   const res = await fetch(`${API_BASE_URL}/user/jobs/${jobId}/candidates/bulk-status`, {
//     method: 'POST',
//     headers: {
//       ...getHeaders(),
//       "Content-Type": "application/json",
//     },
//     body: JSON.stringify({ candidate_ids: candidateIds, status, target_phone: targetPhone })
//   });
//   if (!res.ok) throw new Error(await getErrorMessage(res, 'Failed to update candidates in bulk'));
//   return await res.json();
// };


// // --------------------------------------------------
// // EXTERNAL RESUME MATCHING API
// // --------------------------------------------------

// export const getRequisitions = async () => {
//   const response = await fetch(`${API_BASE_URL}/resume-matching/requisitions`, {
//     method: "GET",
//     headers: getHeaders(),
//   });
//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to fetch requisitions."));
//   }
//   return response.json();
// };

// export const createJobFromRequisition = async (vereqNumber) => {
//   const response = await fetch(`${API_BASE_URL}/resume-matching/requisitions/${vereqNumber}/create-job`, {
//     method: "POST",
//     headers: getHeaders(),
//   });
//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to create job from requisition."));
//   }
//   return response.json();
// };

// export const fetchTopCandidates = async (jobId, vereqNumber) => {
//   const response = await fetch(`${API_BASE_URL}/jobs/${jobId}/resume-matching?vereq_number=${vereqNumber}`, {
//     method: "POST",
//     headers: getHeaders(),
//   });
//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to fetch top candidates."));
//   }
//   return response.json();
// };


// // --------------------------------------------------
// // NAUKRI-STYLE OUTREACH ARRAY
// // --------------------------------------------------

// export const sendNaukriOutreach = async ({ jobId, candidates, companyName, automate = "yes" }) => {
//   const payload = {
//     candidates,
//     ...(jobId ? { job_id: jobId } : {}),
//     ...(companyName ? { company_name: companyName } : {}),
//     automate,
//   };
//   const res = await fetch(`${API_BASE_URL}/outreach/send-array`, {
//     method: "POST",
//     headers: {
//       ...getHeaders(),
//       "Content-Type": "application/json",
//     },
//     body: JSON.stringify(payload),
//   });
//   if (!res.ok) {
//     throw new Error(await getErrorMessage(res, "Failed to send outreach."));
//   }
//   return res.json();
// };

// export const getPendingOutreach = async () => {
//   const res = await fetch(`${API_BASE_URL}/outreach/pending`, {
//     method: "GET",
//     headers: getHeaders(),
//   });
//   if (!res.ok) {
//     throw new Error(await getErrorMessage(res, "Failed to fetch pending candidates."));
//   }
//   return res.json();
// };

// export const sendPendingOutreach = async (jobCandidateIds) => {
//   const res = await fetch(`${API_BASE_URL}/outreach/send-pending`, {
//     method: "POST",
//     headers: {
//       ...getHeaders(),
//       "Content-Type": "application/json",
//     },
//     body: JSON.stringify({ job_candidate_ids: jobCandidateIds }),
//   });
//   if (!res.ok) {
//     throw new Error(await getErrorMessage(res, "Failed to send outreach to selected candidates."));
//   }
//   return res.json();
// };



// // --------------------------------------------------
// // WHATSAPP INTEGRATION GATEWAY
// // --------------------------------------------------

// export const gatewayAddCandidate = async (candidateInput) => {
//   const response = await fetch(`${API_BASE_URL}/gateway/candidates`, {
//     method: "POST",
//     headers: {
//       ...getHeaders(),
//       "Content-Type": "application/json",
//     },
//     body: JSON.stringify(candidateInput),
//   });

//   if (!response.ok) {
//     throw new Error(
//       await getErrorMessage(
//         response,
//         "Failed to create candidate and schedule interview."
//       )
//     );
//   }

//   return response.json();
// };

// export const gatewayGetSchedules = async (filters = {}) => {
//   const cleanParams = new URLSearchParams();
//   Object.entries(filters).forEach(([key, val]) => {
//     if (val !== undefined && val !== null && val !== "") {
//       cleanParams.append(key, String(val));
//     }
//   });

//   const url = `${API_BASE_URL}/gateway/schedules${
//     cleanParams.toString() ? `?${cleanParams.toString()}` : ""
//   }`;

//   const response = await fetch(url, {
//     method: "GET",
//     headers: getHeaders(),
//   });

//   if (!response.ok) {
//     throw new Error(
//       await getErrorMessage(response, "Failed to fetch scheduled interviews.")
//     );
//   }

//   return response.json();
// };

// export const gatewayGetInterviewResults = async (filters = {}) => {
//   const cleanParams = new URLSearchParams();
//   Object.entries(filters).forEach(([key, val]) => {
//     if (val !== undefined && val !== null && val !== "") {
//       cleanParams.append(key, String(val));
//     }
//   });

//   const url = `${API_BASE_URL}/gateway/interview-results${
//     cleanParams.toString() ? `?${cleanParams.toString()}` : ""
//   }`;

//   const response = await fetch(url, {
//     method: "GET",
//     headers: getHeaders(),
//   });

//   if (!response.ok) {
//     throw new Error(
//       await getErrorMessage(response, "Failed to fetch interview results.")
//     );
//   }

//   return response.json();
// };

// export const gatewayGetJoinedInterviews = async (filters = {}) => {
//   const cleanParams = new URLSearchParams();
//   Object.entries(filters).forEach(([key, val]) => {
//     if (val !== undefined && val !== null && val !== "") {
//       cleanParams.append(key, String(val));
//     }
//   });

//   const url = `${API_BASE_URL}/gateway/interviews-joined${
//     cleanParams.toString() ? `?${cleanParams.toString()}` : ""
//   }`;

//   const response = await fetch(url, {
//     method: "GET",
//     headers: getHeaders(),
//   });

//   if (!response.ok) {
//     throw new Error(
//       await getErrorMessage(response, "Failed to fetch joined interview reports.")
//     );
//   }

//   return response.json();
// };


// // --------------------------------------------------
// // CONTACT HISTORY MANAGER
// // --------------------------------------------------

// export const getContactHistorySuggestions = async (q, limit = 12) => {
//   if (!q) return [];
//   const params = new URLSearchParams({ q, limit: String(limit) });
//   const response = await fetch(`${API_BASE_URL}/contact-history/suggestions?${params}`, {
//     method: "GET",
//     headers: getHeaders(),
//   });

//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to fetch suggestions."));
//   }

//   const data = await response.json();
//   return data.suggestions || [];
// };

// export const lookupCandidateContactInfo = async (phones) => {
//   const response = await fetch(`${API_BASE_URL}/contact-history/lookup`, {
//     method: "POST",
//     headers: {
//       "Content-Type": "application/json",
//       ...getHeaders(),
//     },
//     body: JSON.stringify({ phones }),
//   });

//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to look up candidate contact info."));
//   }

//   const data = await response.json();
//   return data.data || [];
// };

// export const resetCandidateContactHistory = async (phones = [], clearAll = false) => {
//   const response = await fetch(`${API_BASE_URL}/contact-history/reset`, {
//     method: "POST",
//     headers: {
//       "Content-Type": "application/json",
//       ...getHeaders(),
//     },
//     body: JSON.stringify({ phones, clear_all: clearAll }),
//   });

//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to reset contact history."));
//   }

//   return response.json();
// };

// export const deleteCandidateByPhone = async (phones) => {
//   const phoneList = Array.isArray(phones) ? phones : [phones];
//   const response = await fetch(`${API_BASE_URL}/contact-history/delete-candidate`, {
//     method: "POST",
//     headers: {
//       "Content-Type": "application/json",
//       ...getHeaders(),
//     },
//     body: JSON.stringify({ phones: phoneList }),
//   });

//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to delete candidate from database."));
//   }

//   return response.json();
// };

// export const getSavedContactHistory = async (limit = 50) => {
//   const params = new URLSearchParams({ limit: String(limit) });
//   const response = await fetch(`${API_BASE_URL}/contact-history/history?${params}`, {
//     method: "GET",
//     headers: getHeaders(),
//   });

//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to fetch search history."));
//   }

//   const data = await response.json();
//   return data.history || [];
// };

// export const deleteSavedContactHistory = async (identifier) => {
//   const response = await fetch(`${API_BASE_URL}/contact-history/history/${encodeURIComponent(identifier)}`, {
//     method: "DELETE",
//     headers: getHeaders(),
//   });

//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to delete item from search history."));
//   }

//   return response.json();
// };

// export const clearAllSavedContactHistory = async () => {
//   const response = await fetch(`${API_BASE_URL}/contact-history/history`, {
//     method: "DELETE",
//     headers: getHeaders(),
//   });

//   if (!response.ok) {
//     throw new Error(await getErrorMessage(response, "Failed to clear search history."));
//   }

//   return response.json();
// };
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api").replace(/\/+$/, "");
/*
  Your backend requires X-User-Id for:
  - creating a job
  - screening a job
  - fetching candidates

  For now we read it from sessionStorage.
  Later we can connect this to your login properly.
*/
const getUserId = () => {
  return sessionStorage.getItem("userId");
};

const getHeaders = () => {
  const token = sessionStorage.getItem("accessToken");

  return token
    ? {
        "Authorization": `Bearer ${token}`,
      }
    : {};
};

const getErrorMessage = async (response, fallback) => {
  try {
    const data = await response.json();

    if (typeof data === "string") {
      return data;
    }

    return (
      data?.detail ||
      data?.message ||
      data?.error ||
      fallback
    );
  } catch {
    return fallback;
  }
};





// --------------------------------------------------
// GET USER JOBS
// --------------------------------------------------

export const getUserJobs = async () => {
  
  const response = await fetch(
    `${API_BASE_URL}/user/jobs`,
    {
      method: "GET",
      headers: getHeaders(),
    }
  );

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        "Failed to fetch jobs."
      )
    );
  }

  return response.json();
};


// --------------------------------------------------
// GET CANDIDATES FOR JOB
// --------------------------------------------------

export const getJobCandidates = async (jobId) => {
  const response = await fetch(
    `${API_BASE_URL}/user/jobs/${jobId}/candidates`,
    {
      method: "GET",
      headers: getHeaders(),
    }
  );

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        "Failed to fetch candidates."
      )
    );
  }

  return response.json();
};



// --------------------------------------------------
// GET USER DASHBOARD
// --------------------------------------------------

export const getUserDashboard = async () => {
  const response = await fetch(
    `${API_BASE_URL}/user/dashboard`,
    {
      method: "GET",
      headers: getHeaders(),
    }
  );

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        "Failed to fetch dashboard data."
      )
    );
  }

  return response.json();
};

export const markCandidateContacted = async (jobId, candidateId) => {
  const res = await fetch(`${API_BASE_URL}/user/jobs/${jobId}/candidates/${candidateId}/contact`, {
    method: 'POST',
    headers: getHeaders()
  });
  if (!res.ok) throw new Error('Failed to mark contacted');
  return await res.json();
};

export const saveRecruiterUpdate = async (jobCandidateId, { status = '', note = '' }) => {
  const response = await fetch(`${API_BASE_URL}/user/job-candidates/${encodeURIComponent(jobCandidateId)}/updates`, {
    method: 'POST',
    headers: { ...getHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, note }),
  });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response, 'Failed to save update.'));
  }
  return response.json();
};

// Interview and test results for candidates who took them between two dates (YYYY-MM-DD)
export const getInterviewResults = async (startDate, endDate) => {
  const params = new URLSearchParams({ start_date: startDate, end_date: endDate });
  const response = await fetch(`${API_BASE_URL}/user/interview-results?${params}`, { headers: getHeaders() });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response, 'Failed to load interview results.'));
  }
  return response.json();
};

// Interested candidates nobody has claimed yet (polled for notifications)
export const getUnclaimedCandidates = async () => {
  const response = await fetch(`${API_BASE_URL}/user/claims/unclaimed`, { headers: getHeaders() });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response, 'Failed to load new interested candidates.'));
  }
  return response.json();
};

// Claim an interested candidate; fails with "Already claimed by <name>" if another recruiter was first
export const claimCandidate = async (jobCandidateId) => {
  const response = await fetch(`${API_BASE_URL}/user/job-candidates/${encodeURIComponent(jobCandidateId)}/claim`, {
    method: 'POST',
    headers: getHeaders(),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    const error = new Error(detail?.message || (typeof detail === 'string' ? detail : 'Failed to claim candidate.'));
    if (response.status === 409 && detail?.claimed_by) {
      error.claim = { claimed_by: detail.claimed_by, claimed_by_id: detail.claimed_by_id, claimed_at: detail.claimed_at };
    }
    throw error;
  }
  return data;
};

// --------------------------------------------------
// CLAIM TRANSFER (admin moves claimed candidates between recruiters)
// --------------------------------------------------

const getJson = async (path, fallback) => {
  const response = await fetch(`${API_BASE_URL}${path}`, { headers: getHeaders() });
  if (!response.ok) throw new Error(await getErrorMessage(response, fallback));
  return response.json();
};

const postJson = async (path, body, fallback) => {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { ...getHeaders(), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await getErrorMessage(response, fallback));
  return response.json();
};

// Active recruiters for the "from" and "to" pickers
export const getClaimRecruiters = () => getJson('/admin/claims/recruiters', 'Failed to load recruiters.');

// A recruiter's current claims, grouped by requisition ID
export const getRecruiterClaims = (userId) =>
  getJson(`/admin/claims/recruiters/${encodeURIComponent(userId)}/claims`, 'Failed to load claimed candidates.');

// Move the chosen claimed candidates to another recruiter
export const transferClaims = ({ fromUserId, toUserId, jobCandidateIds }) => postJson(
  '/admin/claims/transfer',
  { from_user_id: fromUserId, to_user_id: toUserId, job_candidate_ids: jobCandidateIds },
  'Failed to transfer claims.',
);

// Audit log of recent transfers
export const getRecentClaimTransfers = () => getJson('/admin/claims/transfers', 'Failed to load transfer history.');

// Transfers made to the signed-in recruiter that they haven't dismissed yet
export const getUnseenClaimTransfers = () => getJson('/user/claims/transfers/unseen', 'Failed to load transferred claims.');

export const markClaimTransferSeen = (transferId) => postJson(
  `/user/claims/transfers/${encodeURIComponent(transferId)}/seen`,
  undefined,
  'Failed to dismiss notification.',
);

// Admin: every registered user, with whether they can log in
export const getAdminUsers = async () => {
  const response = await fetch(`${API_BASE_URL}/admin/users`, { headers: getHeaders() });
  if (!response.ok) throw new Error(await getErrorMessage(response, 'Failed to load users.'));
  return response.json();
};

// Admin: make one or more users active (can log in) or inactive (blocked); needs the user-status password
export const setUsersStatus = async (userIds, isActive, password) => {
  const response = await fetch(`${API_BASE_URL}/admin/users/status`, {
    method: 'POST',
    headers: { ...getHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_ids: userIds, is_active: isActive, password }),
  });
  if (!response.ok) throw new Error(await getErrorMessage(response, 'Failed to change status.'));
  return response.json();
};

export const getAllCandidates = async () => {
  const res = await fetch(`${API_BASE_URL}/user/candidates`, {
    headers: getHeaders()
  });
  if (!res.ok) throw new Error('Failed to fetch candidates');
  return await res.json();
};

export const getOutreachData = async (candidateId = null) => {
  const url = candidateId
    ? `${API_BASE_URL}/user/outreach?candidate_id=${encodeURIComponent(candidateId)}`
    : `${API_BASE_URL}/user/outreach`;
  const res = await fetch(url, {
    headers: getHeaders()
  });
  if (!res.ok) throw new Error('Failed to fetch outreach data');
  return await res.json();
};

export const updateCandidateStatus = async (jobId, candidateId, status, targetPhone = null) => {
  const res = await fetch(`${API_BASE_URL}/user/jobs/${jobId}/candidates/${candidateId}/status`, {
    method: 'POST',
    headers: {
      ...getHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ status, target_phone: targetPhone })
  });
  if (!res.ok) throw new Error('Failed to update candidate status');
  return await res.json();
};

export const bulkUpdateCandidateStatus = async (jobId, candidateIds, status = 'CONTACTED', targetPhone = null) => {
  const res = await fetch(`${API_BASE_URL}/user/jobs/${jobId}/candidates/bulk-status`, {
    method: 'POST',
    headers: {
      ...getHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ candidate_ids: candidateIds, status, target_phone: targetPhone })
  });
  if (!res.ok) throw new Error(await getErrorMessage(res, 'Failed to update candidates in bulk'));
  return await res.json();
};


// --------------------------------------------------
// EXTERNAL RESUME MATCHING API
// --------------------------------------------------

export const getRequisitions = async () => {
  const response = await fetch(`${API_BASE_URL}/resume-matching/requisitions`, {
    method: "GET",
    headers: getHeaders(),
  });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to fetch requisitions."));
  }
  return response.json();
};

export const createJobFromRequisition = async (vereqNumber) => {
  const response = await fetch(`${API_BASE_URL}/resume-matching/requisitions/${vereqNumber}/create-job`, {
    method: "POST",
    headers: getHeaders(),
  });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to create job from requisition."));
  }
  return response.json();
};

export const fetchTopCandidates = async (jobId, vereqNumber) => {
  const response = await fetch(`${API_BASE_URL}/jobs/${jobId}/resume-matching?vereq_number=${vereqNumber}`, {
    method: "POST",
    headers: getHeaders(),
  });
  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to fetch top candidates."));
  }
  return response.json();
};


// --------------------------------------------------
// NAUKRI-STYLE OUTREACH ARRAY
// --------------------------------------------------

export const sendNaukriOutreach = async ({ jobId, candidates, companyName, automate = "yes" }) => {
  const payload = {
    candidates,
    ...(jobId ? { job_id: jobId } : {}),
    ...(companyName ? { company_name: companyName } : {}),
    automate,
  };
  const res = await fetch(`${API_BASE_URL}/outreach/send-array`, {
    method: "POST",
    headers: {
      ...getHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await getErrorMessage(res, "Failed to send outreach."));
  }
  return res.json();
};

const getOutreachQueue = async (queue) => {
  const res = await fetch(`${API_BASE_URL}/outreach/${queue}`, {
    method: "GET",
    headers: getHeaders(),
  });
  if (!res.ok) {
    throw new Error(await getErrorMessage(res, `Failed to fetch ${queue} candidates.`));
  }
  return res.json();
};

const sendQueuedOutreach = async (action, jobCandidateIds) => {
  const res = await fetch(`${API_BASE_URL}/outreach/${action}`, {
    method: "POST",
    headers: {
      ...getHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ job_candidate_ids: jobCandidateIds }),
  });
  if (!res.ok) {
    throw new Error(await getErrorMessage(res, "Failed to send outreach to selected candidates."));
  }
  return res.json();
};

export const getPendingOutreach = () => getOutreachQueue("pending");
export const getFailedOutreach = () => getOutreachQueue("failed");
export const sendPendingOutreach = (ids) => sendQueuedOutreach("send-pending", ids);
export const retryFailedOutreach = (ids) => sendQueuedOutreach("retry-failed", ids);

// --------------------------------------------------
// WHATSAPP INTEGRATION GATEWAY
// --------------------------------------------------

export const gatewayAddCandidate = async (candidateInput) => {
  const response = await fetch(`${API_BASE_URL}/gateway/candidates`, {
    method: "POST",
    headers: {
      ...getHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(candidateInput),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        "Failed to create candidate and schedule interview."
      )
    );
  }

  return response.json();
};

export const gatewayGetSchedules = async (filters = {}) => {
  const cleanParams = new URLSearchParams();
  Object.entries(filters).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== "") {
      cleanParams.append(key, String(val));
    }
  });

  const url = `${API_BASE_URL}/gateway/schedules${
    cleanParams.toString() ? `?${cleanParams.toString()}` : ""
  }`;

  const response = await fetch(url, {
    method: "GET",
    headers: getHeaders(),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(response, "Failed to fetch scheduled interviews.")
    );
  }

  return response.json();
};

export const gatewayGetInterviewResults = async (filters = {}) => {
  const cleanParams = new URLSearchParams();
  Object.entries(filters).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== "") {
      cleanParams.append(key, String(val));
    }
  });

  const url = `${API_BASE_URL}/gateway/interview-results${
    cleanParams.toString() ? `?${cleanParams.toString()}` : ""
  }`;

  const response = await fetch(url, {
    method: "GET",
    headers: getHeaders(),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(response, "Failed to fetch interview results.")
    );
  }

  return response.json();
};

export const gatewayGetJoinedInterviews = async (filters = {}) => {
  const cleanParams = new URLSearchParams();
  Object.entries(filters).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== "") {
      cleanParams.append(key, String(val));
    }
  });

  const url = `${API_BASE_URL}/gateway/interviews-joined${
    cleanParams.toString() ? `?${cleanParams.toString()}` : ""
  }`;

  const response = await fetch(url, {
    method: "GET",
    headers: getHeaders(),
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(response, "Failed to fetch joined interview reports.")
    );
  }

  return response.json();
};


// --------------------------------------------------
// CONTACT HISTORY MANAGER
// --------------------------------------------------

export const getContactHistorySuggestions = async (q, limit = 12) => {
  if (!q) return [];
  const params = new URLSearchParams({ q, limit: String(limit) });
  const response = await fetch(`${API_BASE_URL}/contact-history/suggestions?${params}`, {
    method: "GET",
    headers: getHeaders(),
  });

  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to fetch suggestions."));
  }

  const data = await response.json();
  return data.suggestions || [];
};

export const lookupCandidateContactInfo = async (phones) => {
  const response = await fetch(`${API_BASE_URL}/contact-history/lookup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getHeaders(),
    },
    body: JSON.stringify({ phones }),
  });

  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to look up candidate contact info."));
  }

  const data = await response.json();
  return data.data || [];
};

export const resetCandidateContactHistory = async (phones = [], clearAll = false, password = '') => {
  const response = await fetch(`${API_BASE_URL}/contact-history/reset`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getHeaders(),
    },
    body: JSON.stringify({ phones, clear_all: clearAll, password }),
  });

  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to reset contact history."));
  }

  return response.json();
};

export const deleteCandidateByPhone = async (phones, password = '') => {
  const phoneList = Array.isArray(phones) ? phones : [phones];
  const response = await fetch(`${API_BASE_URL}/contact-history/delete-candidate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getHeaders(),
    },
    body: JSON.stringify({ phones: phoneList, password }),
  });

  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to delete candidate from database."));
  }

  return response.json();
};

export const getSavedContactHistory = async (limit = 50) => {
  const params = new URLSearchParams({ limit: String(limit) });
  const response = await fetch(`${API_BASE_URL}/contact-history/history?${params}`, {
    method: "GET",
    headers: getHeaders(),
  });

  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to fetch search history."));
  }

  const data = await response.json();
  return data.history || [];
};

export const deleteSavedContactHistory = async (identifier) => {
  const response = await fetch(`${API_BASE_URL}/contact-history/history/${encodeURIComponent(identifier)}`, {
    method: "DELETE",
    headers: getHeaders(),
  });

  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to delete item from search history."));
  }

  return response.json();
};

export const clearAllSavedContactHistory = async () => {
  const response = await fetch(`${API_BASE_URL}/contact-history/history`, {
    method: "DELETE",
    headers: getHeaders(),
  });

  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Failed to clear search history."));
  }

  return response.json();
};

// --------------------------------------------------
// DOWNLOAD CANDIDATE CV (backend fetches it from cv_link)
// --------------------------------------------------

const fetchCandidateCv = async (jobCandidateId, inline = false) => {
  const response = await fetch(
    `${API_BASE_URL}/user/job-candidates/${jobCandidateId}/cv${inline ? "?inline=true" : ""}`,
    { headers: getHeaders() }
  );

  if (!response.ok) {
    throw new Error(await getErrorMessage(response, "Could not load the CV."));
  }

  const disposition = response.headers.get("Content-Disposition") || "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] || "CV.pdf";
  return { blob: await response.blob(), filename };
};

// Opens the CV in a new tab
export const viewCandidateCv = async (jobCandidateId) => {
  // Open the tab during the click itself; opened later, the browser's popup blocker would stop it
  const tab = window.open("", "_blank");
  try {
    const { blob } = await fetchCandidateCv(jobCandidateId, true);
    const fileUrl = URL.createObjectURL(blob);
    if (tab) tab.location.href = fileUrl;
    else window.open(fileUrl, "_blank");
    setTimeout(() => URL.revokeObjectURL(fileUrl), 60_000);
  } catch (err) {
    tab?.close();
    throw err;
  }
};

// Saves the CV as a file
export const downloadCandidateCv = async (jobCandidateId) => {
  const { blob, filename } = await fetchCandidateCv(jobCandidateId);
  const fileUrl = URL.createObjectURL(blob);

  // Save the file through a temporary link, then free the memory
  const link = document.createElement("a");
  link.href = fileUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
};


