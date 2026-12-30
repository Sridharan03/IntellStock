# 📦 IntellStock – AI-Powered Smart Warehouse Management System

**Intelligent Inventory Management | Demand Forecasting | Festival Prediction | AI Decision Support**

IntellStock is an AI-powered warehouse management system designed to help businesses manage inventory, predict future demand, identify stock risks, and make smarter procurement decisions.

It combines inventory analytics, machine learning, and an AI-powered assistant to transform warehouse data into actionable business insights.

---

## 🎯 Project Objectives

- Simplify warehouse and inventory management.
- Predict future product demand using historical stock movements.
- Identify stock shortages, overstocking, and unusual inventory transactions.
- Forecast demand increases during festivals and seasonal events.
- Recommend optimal stock replenishment and purchasing decisions.
- Provide intelligent warehouse insights through an AI Copilot.

The warehouse manager needs to know:
1. Which products are running out of stock?
2. Which products are overstocked?
3. How much stock will be required next month?
4. Will demand increase during Diwali or Pongal?
5. When should the company place purchase orders?
6. Which products should be replenished first?

IntellStock goes further by using predictive analytics, machine learning and AI-assisted decision support to help warehouse managers make better decisions.


---

## ✨ Key Features

| Module | Description |
|---|---|
| 📊 Dashboard | Overview of inventory, warehouse performance, stock value, and risks. |
| 📦 Inventory Management | Manage products, stock-in, stock-out, and warehouse transfers. |
| 🔮 Demand Forecasting | Predict future product demand using historical inventory movements. |
| 🎉 Festival Prediction | Estimate seasonal and festival-related demand increases. |
| 🤖 AI Copilot | Ask questions about inventory and receive data-backed AI insights. |
| ⚠️ Risk Detection | Identify stockout risks, overstocking, and unusual transactions. |
| 📈 RFM Analytics | Segment products using Recency, Frequency, and Monetary-related transaction aggregates. |
| 🏭 Warehouse Management | Monitor warehouse capacity, utilization, zones, and inventory value. |
| 🚚 Supplier Management | Evaluate suppliers based on reliability, quality, cost, and delivery performance. |
| 🛒 Procurement Management | Manage purchase orders and recommended replenishment quantities. |
| 📱 Asset Tracking | Generate QR-based tracking information for warehouse assets. |
| 📑 Reports & Audit Logs | View operational reports, export inventory data, and track activities. |

---

## 🔄 System Workflow

The following diagram explains how IntellStock processes warehouse data and generates intelligent recommendations.

```mermaid
flowchart TD
    A([Start]) --> B[User Login]
    B --> C[Dashboard]
    C --> D[Upload Inventory CSV Dataset]
    D --> E[Validate and Process Dataset]
    E --> F[Store Data in Warehouse Workspace]

    F --> G[Inventory Management]
    G --> H[Historical Stock Movement Analysis]

    H --> I[AI and ML Processing]

    I --> J[Demand Forecasting]
    I --> K[Festival Demand Prediction]
    I --> L[Anomaly Detection]
    I --> M[RFM Analytics]

    J --> N[Inventory Risk Analysis]
    K --> N
    L --> N
    M --> O[Warehouse Intelligence]

    N --> P[AI Copilot]
    O --> P

    P --> Q[Smart Recommendations]
    Q --> R[Stock Replenishment]
    Q --> S[Purchase Orders]
    Q --> T[Warehouse Transfers]

    R --> U[Reports and Dashboard Updates]
    S --> U
    T --> U

    U --> V([End])
```

### Workflow Explanation

1. **User Authentication:** Users log in according to their assigned roles and permissions.
2. **Dataset Upload:** The user uploads a CSV file containing product, inventory, warehouse, and supplier information.
3. **Data Validation:** The system checks required columns, missing values, and invalid data.
4. **Inventory Processing:** Product information, stock quantities, and historical movements are processed.
5. **AI/ML Analysis:** The system performs demand forecasting, risk analysis, anomaly detection, and RFM analytics.
6. **Festival Prediction:** Seasonal events and festival demand multipliers are considered during inventory planning.
7. **AI Copilot:** Users can ask questions about the warehouse data and receive contextual answers.
8. **Smart Recommendations:** The system helps identify replenishment requirements, purchase orders, and warehouse transfers.
9. **Reports:** Inventory insights, operational reports, and audit information are made available through the dashboard.

---

## 🧠 AI and Machine Learning

IntellStock uses multiple analytical techniques to support warehouse decision-making.

| Algorithm / Technology | Purpose |
|---|---|
| XGBoost Regression | Time-series demand forecasting when the optional package is available. |
| Seasonal Weekly Baseline | Fallback forecasting method when XGBoost is unavailable. |
| K-Means Clustering | RFM-based segmentation of product transaction aggregates. |
| Isolation Forest | Detect unusual inventory movements. |
| Gradient Boosting | Optional forecasting/analytics fallback as described in the project documentation. |
| Rule-Based Risk Analysis | Calculate stockout probability, overstock levels, and reorder quantities. |
| Gemini API | Power the conversational AI Copilot. |

**AI Copilot:** Uses the Gemini API (`@google/genai` Interactions API) to generate answers using relevant information retrieved from the current warehouse workspace. It can also support proposed operational actions that require user confirmation.

---

## 🛠️ Technology Stack

### Frontend
- HTML5 – Web page structure.
- CSS3 – Styling and responsive layouts.
- JavaScript – Frontend functionality and API communication.

### Backend
- Python 3.10+ – Core application logic.
- Python HTTP Server – Backend server and REST API endpoints.
- SQLite – Database for persistent application data.
- CSV – Inventory dataset import and report export.

### AI & Machine Learning
- Scikit-learn – Machine learning and anomaly detection.
- XGBoost – Optional demand forecasting model.
- K-Means – RFM-based clustering.
- Isolation Forest – Anomaly detection.
- Gemini API – AI Copilot integration.

### Supporting Libraries
- Requests – API communication.
- QRCode – QR code generation.
- Python Standard Library – Data processing, HTTP handling, database operations, and utilities.

---

## 🏗️ Application Architecture

```mermaid
flowchart TB
    A[User] --> B[Frontend]
    B --> C[HTML CSS JavaScript]
    C --> D[Python HTTP Server]
    D --> E[REST API Endpoints]

    E --> F[Authentication and Authorization]
    E --> G[Inventory Management]
    E --> H[Analytics and Business Logic]
    E --> I[Dataset Import]

    G --> J[(SQLite Database)]
    H --> J
    I --> K[Session-Based Workspace]

    H --> L[Machine Learning Engine]
    L --> M[XGBoost / Scikit-learn / Fallback Models]

    H --> N[AI Copilot Service]
    N --> O[Gemini API]

    E --> P[Reports and Recommendations]
    P --> B
```

---

## 📂 Project Structure

```text
IntellStock/
│
├── app/
│   ├── db.py
│   ├── logic.py
│   ├── ai_engine.py
│   ├── geminiCopilot.js
│   ├── dataset_import.py
│   ├── seed.py
│   ├── product_management.py
│   └── ...
│
├── dataset/
│   └── dataset.csv
│
├── static/
│   ├── index.html
│   ├── styles.css
│   └── app.js
│
├── tests/
│
├── .env.example
├── .gitignore
├── requirements.txt
├── requirements-optional.txt
├── README.md
└── run.py
```

---

## ⚙️ Installation and Setup

### 1. Clone the Repository

```bash
git clone https://github.com/Sridharan03/IntellStock.git
cd IntellStock
```

### 2. Create a Virtual Environment

**Windows:**

```bash
python -m venv .venv
.venv\Scripts\activate
```

**Linux / macOS:**

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Install Dependencies

```bash
pip install -r requirements.txt
```

For optional machine learning packages:

```bash
pip install -r requirements-optional.txt
```

### 4. Configure the Gemini API

Create a `.env` file in the project root and add:

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-helium
```

The API key is required for AI Copilot functionality. `GEMINI_MODEL` is optional and defaults to `gemini-helium`. Never upload your actual `.env` file or API key to GitHub.

### 5. Run the Application

```bash
python run.py
```

### 6. Open in Browser

```text
http://127.0.0.1:8000
```

---

## 🔐 Demo Login Credentials

The project includes sample accounts for demonstration.

| Role | Username | Password |
|---|---|---|
| Administrator | `admin` | `123` |
| Warehouse Manager | `alex` | `intellstock123` |
| Procurement Manager | `ravi` | `proc123` |
| Operator | `neha` | `ops123` |
| Viewer | `viewer` | `view123` |

**Note:** These are demonstration credentials. Replace them and apply appropriate security controls before any production deployment.

---

## 📊 Dataset Information

The application supports CSV-based inventory dataset uploads.

Required columns:

- `sku`
- `product_name`
- `category`
- `selling_price`
- `current_stock`
- `warehouse_name`
- `supplier_name`

Additional optional columns can provide historical transaction aggregates, supplier details, warehouse information, festival data, and demand forecasts.

The bundled dataset can be used to explore the application's analytics and RFM functionality.

---

## 🔒 Important Data and Deployment Notes

- The application uses SQLite for persistent application data.
- CSV uploads are processed into a session-specific in-memory workspace. Imported workspace data should not be assumed to survive logout or server restart.
- The application includes role-based access controls and audit logging.
- Configure the Gemini API key through backend environment variables (`GEMINI_API_KEY`).
- Do not expose secrets, API keys, or production credentials in GitHub.
- Disable demo reset settings and configure HTTPS, secure credentials, and persistent backups before production use.

---

## 🚀 Future Enhancements

- More advanced time-series forecasting and model evaluation.
- Real-time inventory synchronization.
- Automated low-stock notifications.
- Enhanced supplier performance prediction.
- Multi-warehouse optimization.
- Cloud database integration and persistent uploaded workspaces.
- Advanced AI-powered procurement planning.
- Mobile-friendly warehouse operations.

---

## 🏆 Project Achievement

**Second Prize – Hackathon, SNS College, Coimbatore**

IntellStock was developed as an intelligent warehouse management solution combining inventory analytics, machine learning, and AI-powered decision support.

---

## 👨‍💻 Developed By

**Sridharan P.**

B.Tech Electronics and Communication Engineering  
AI & ML Enthusiast | Python Developer

GitHub: [@Sridharan03](https://github.com/Sridharan03)

---

⭐ If you find this project interesting, consider giving the repository a star!

