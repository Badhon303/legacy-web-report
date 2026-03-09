const API_URL = `http://${window.location.hostname}:3000`;

// Existing report fetch logic
function showReport(reportType) {
    fetch(`${API_URL}/api/reports/${reportType}`, { credentials: 'include' })
        .then(response => response.json())
        .then(data => {
            let html = `<h3>${reportType.replace(/-/g, ' ').toUpperCase()}</h3>`;
            html += `<table border="1">
                        <tr>
                            <th>From RBU</th>
                            <th>Total Quantity</th>
                        </tr>`;
            data.forEach(row => {
                html += `<tr>
                            <td>${row.fromRBU}</td>
                            <td>${row.totalQuantity}</td>
                         </tr>`;
            });
            html += `</table>`;
            document.getElementById('report-container').innerHTML = html;
        })
        .catch(error => console.error('Error fetching report:', error));
}

// Chatbot logic
async function handleAIQuery() {
    const query = document.getElementById('ai-query').value;

    try {
        const response = await fetch(`${API_URL}/api/ai-query`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({ query }),
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const result = await response.json();

        if (result.success) {
            document.getElementById('ai-output').innerText = result.result;
        } else {
            document.getElementById('ai-output').innerText = 'Error: ' + result.error;
        }
    } catch (error) {
        console.error('Error:', error);
        document.getElementById('ai-output').innerText = 'Request failed: ' + error.message;
    }
}