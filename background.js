const BACKEND_URL = "http://localhost:3000/api";

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "syncState") {
    fetch(`${BACKEND_URL}/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request.data)
    })
    .then(res => res.json())
    .then(data => sendResponse(data))
    .catch(err => sendResponse({ success: false, error: err.message }));
    
    return true; // async
  }

  if (request.action === "checkDiff") {
    fetch(`${BACKEND_URL}/check-diff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request.data)
    })
    .then(res => res.json())
    .then(data => {
      // The API returns either { status: 'up_to_date' } or { status: 'diff_found', analysis: ... } or { error: ... }
      if (data.error) {
        sendResponse({ success: false, error: data.error });
      } else {
        sendResponse({ success: true, data: data });
      }
    })
    .catch(err => sendResponse({ success: false, error: err.message }));
    
    return true; // async
  }

  // legacy support for the old PR investigator popup if needed
  if (request.action === "investigate") {
    sendResponse({ success: false, error: "Legacy investigate endpoint deprecated." });
    return true;
  }
});
