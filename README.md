# IntellStock

Intelligent warehouse inventory, festival demand prediction, and AI decision support dashboard.

## Requirements

Python 3.10 or newer. The backend is built on the Python standard library
plus the small packages in `requirements.txt`.

## Run

Clone the repository, create a virtual environment, install the backend
dependencies, then start the server.

```bash
git clone https://github.com/btechece241829-del/warex-ai.git
cd warex-ai

python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt
python run.py
```

Open http://127.0.0.1:8000

For local bootstrap, demo login is `admin` / `123` (and `viewer` / `view123`
for read-only access). Startup preserves existing business data. To explicitly
clear the local demo database, set `RESET_DEMO_DATA=true` for one run; never
use that setting in production.

## Changing the Groq API key

Copy `.env.example` to `.env`, then edit only `GROQ_API_KEY`:

```env
GROQ_API_KEY=your_new_groq_key
```

The backend reloads this value from `.env` for each Copilot request. You do
not need to change source code or restart the server. Keep `.env` private and
never commit a real API key.

In production, run behind TLS and a reverse proxy, set a non-default
`CORS_ALLOWED_ORIGINS`, keep `.env` outside source control, and do not enable
`RESET_DEMO_DATA`. API routes require a workspace token; roles are enforced
server-side.

## RFM / AI clustering data

The bundled [`dataset/dataset.csv`](dataset/dataset.csv) includes historical
movement aggregates for every SKU: `transaction_count`,
`last_transaction_date`, and `transaction_quantity`. Import the file after
starting the server to populate the RFM portfolio. The app uses K-Means for
recency, frequency, and monetary segmentation, with a built-in implementation
when scikit-learn is not installed.

`requirements-optional.txt` contains only XGBoost. It is optional: the
dashboard automatically uses Gradient Boosting when XGBoost is unavailable.
