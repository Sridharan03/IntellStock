# 📦 IntellStock – AI-Powered Smart Warehouse Management System

**Intelligent Inventory Management | Demand Forecasting | Festival Intelligence | AI Decision Support**

IntellStock is an AI-powered smart warehouse management system designed to help businesses manage inventory, monitor warehouse operations, predict product demand, identify stock risks, and make smarter procurement decisions.

It combines inventory management, PostgreSQL-based data storage, predictive analytics, machine learning techniques, and Google's Gemini AI to transform warehouse data into actionable business insights.

## 🌐 Live Demo

**Live Application:** [IntellStock – AI-Powered Smart Warehouse Management System](https://intellstock-1.ai.studio)

Explore the live application to experience inventory management, warehouse analytics, demand forecasting, festival intelligence, risk detection, and the Gemini-powered INTELL-BOT.
---

## 🎯 Project Objectives

- Simplify warehouse and inventory management.
- Maintain product and stock information in a PostgreSQL database.
- Monitor stock movements across multiple warehouses.
- Predict future product demand using available historical inventory movements.
- Identify stock shortages, overstocking, and unusual inventory activities.
- Estimate seasonal and festival-related demand increases.
- Evaluate supplier performance and procurement requirements.
- Provide intelligent warehouse recommendations through a Gemini-powered AI Copilot.

The warehouse manager needs to know:

1. Which products are running out of stock?
2. Which products are overstocked?
3. How much stock will be required in the future?
4. Will demand increase during Diwali, Pongal, or other festivals?
5. When should the company place purchase orders?
6. Which suppliers provide better performance?
7. Which warehouse requires inventory optimization?

IntellStock helps answer these questions through inventory analytics, forecasting, machine learning techniques, and AI-assisted decision support.

---

## ✨ Key Features

| Module | Description |
|---|---|
| 📊 Dashboard | Displays inventory value, warehouse performance, stock health, and inventory risks. |
| 📦 Inventory Management | Manage stock-in, stock-out, inventory balances, and warehouse transfers. |
| 🏷️ Product Management | Create, update, manage, and archive products using unique SKUs. |
| 🏭 Warehouse Management | Monitor warehouse capacity, zones, utilization, and inventory distribution. |
| 📱 Asset Tracking | Manage warehouse assets and generate QR-based tracking information. |
| 🚚 Supplier Management | Evaluate suppliers using reliability, quality, delivery, and cost-related metrics. |
| 🛒 Procurement Management | Manage purchase orders, replenishment quantities, and goods receipts. |
| 🔮 Demand Forecasting | Analyze available historical stock movements and imported demand forecasts. |
| 🎉 Festival Intelligence | Estimate festival-related demand changes using seasonal multipliers. |
| 📈 RFM Portfolio | Segment products using Recency, Frequency, and Monetary-related inventory movement metrics. |
| ⚠️ Risk & Anomalies | Identify stockout risks, overstocking, and unusual inventory movements. |
| 🏢 Digital Warehouse | Visualize warehouse information and utilization insights. |
| 🤖 INTELL-BOT | Gemini-powered AI Warehouse Copilot for contextual inventory questions and proposed actions. |
| 📑 Reports & Audit Logs | Generate reports, export inventory information, and track operational activities. |
| 🔐 Authentication | Support user authentication, roles, permissions, and persistent sessions. |

---

## 🔄 System Workflow

The following diagram explains how IntellStock processes warehouse data and generates intelligent recommendations.

```mermaid
flowchart TD
    A([Start]) --> B[User Authentication]
    B --> C[Dashboard]
    C --> D[Import Inventory CSV Dataset]
    D --> E[Validate Dataset]
    E --> F[PostgreSQL Database]

    F --> G[Inventory and Product Management]
    G --> H[Warehouse and Supplier Management]

    H --> I[Inventory Transactions]
    I --> J[Analytics and Intelligence Engine]

    J --> K[Demand Forecasting]
    J --> L[Festival Intelligence]
    J --> M[RFM K-Means Segmentation]
    J --> N[Risk and Anomaly Analysis]

    K --> O[Warehouse Intelligence]
    L --> O
    M --> O
    N --> O

    O --> P[Gemini AI Copilot]
    P --> Q[Smart Recommendations]

    Q --> R[Inventory Replenishment]
    Q --> S[Purchase Orders]
    Q --> T[Warehouse Transfers]

    R --> U[PostgreSQL Database]
    S --> U
    T --> U

    U --> V[Reports and Dashboard Updates]
    V --> W([End])
```

### Workflow Explanation

1. **User Authentication:** Users authenticate through the available login methods and receive permissions based on their assigned roles.
2. **Dataset Upload:** Authorized users upload inventory CSV files containing product, stock, warehouse, supplier, and optional analytical information.
3. **Data Validation:** The backend validates required columns, numeric values, duplicate SKUs, and related records.
4. **Database Storage:** Validated business records are stored in PostgreSQL.
5. **Inventory Processing:** Product information, stock balances, warehouse information, and inventory movements are processed.
6. **Analytics:** The system calculates inventory health, demand insights, supplier metrics, and warehouse utilization.
7. **AI/ML Processing:** K-Means segmentation, seasonal forecasting, and rule-based risk analysis provide additional intelligence.
8. **Festival Intelligence:** Festival dates and demand multipliers help evaluate seasonal inventory requirements.
9. **Gemini AI Copilot:** Users can ask natural-language questions and receive responses using relevant warehouse information.
10. **Smart Recommendations:** The system supports replenishment decisions, purchase requests, purchase order management, and warehouse transfers.
11. **Reports and Audit:** Operational changes and business information are available through reports and audit logs.

---

## 🧠 AI and Machine Learning

IntellStock combines machine learning techniques, analytical calculations, and generative AI to support warehouse decision-making.

| Algorithm / Technology | Purpose |
|---|---|
| Seasonal Weekly Baseline | Forecast future demand using available historical daily stock-out movements. |
| Dataset-Based Forecasting | Use demand predictions and confidence information supplied through imported datasets. |
| K-Means Clustering | Segment products using Recency, Frequency, and Monetary-related metrics. |
| Rule-Based Risk Analysis | Calculate stockout probability, overstock levels, inventory health, and reorder quantities. |
| Rule-Based Anomaly Detection | Identify unusual inventory movements and operational patterns using application-defined conditions. |
| Festival Demand Multipliers | Estimate demand changes associated with festivals and seasonal events. |
| Gemini API | Power the conversational AI Warehouse Copilot. |

### INTELL-BOT – Gemini AI Warehouse Copilot

INTELL-BOT is the conversational AI assistant integrated into IntellStock.

It uses Google's Gemini API through the official `@google/genai` SDK.

The Copilot builds relevant context from warehouse information, including:

- Product catalogue and SKU information.
- Current stock and available inventory.
- Warehouse utilization.
- Supplier performance.
- Demand forecasts.
- Stockout and overstock risks.
- Procurement information.

It supports natural-language warehouse questions and can identify proposed actions such as purchase order creation or cancellation. Operational actions requiring confirmation are handled through the application's backend.

**AI Provider:** Google Gemini API

**Environment Variables:**
- `GEMINI_API_KEY`
- `GEMINI_MODEL`

The API key is accessed by the backend and should never be exposed in frontend code or committed to GitHub.

---

## 🛠️ Technology Stack

### Frontend
- HTML5 – Structures the application pages and components.
- CSS3 – Provides styling, layouts, animations, and responsive interfaces.
- JavaScript – Handles frontend interactions, navigation, API communication, and dynamic rendering.

### Backend
- Node.js – JavaScript runtime for the application server.
- Express.js 5 – Backend framework and REST API routing.
- TypeScript – Used in database modules and typed backend implementation.
- TSX – Executes TypeScript modules in the Node.js application.

### Database and ORM
- PostgreSQL – Relational database for persistent application and warehouse data.
- Drizzle ORM – Database schema definition and database operations.
- PostgreSQL `pg` – PostgreSQL connection pooling and database driver.
- Drizzle Kit – Database schema and migration tooling.

### Authentication and Security
- Firebase Authentication – Authentication support, including Google sign-in.
- Firebase Admin SDK – Server-side Firebase token verification.
- PBKDF2 – Password hashing for password-based accounts.
- PostgreSQL Sessions – Persistent session management.
- Role-Based Access Control (RBAC) – Role and permission management.

### AI and Machine Learning
- Google Gemini API – Conversational AI and warehouse decision support.
- `@google/genai` – Official Google GenAI JavaScript SDK.
- K-Means Clustering – Product-level RFM segmentation implemented in JavaScript.
- Seasonal Weekly Baseline – Historical demand forecasting.
- Rule-Based Analytics – Stockout risk, overstock, inventory health, and anomaly analysis.

### Supporting Libraries and Tools
- QRCode – QR code generation for asset tracking.
- dotenv – Environment variable configuration.
- Git – Version control.
- GitHub – Source code management and collaboration.
- npm – Dependency management.

---

## 🏗️ Application Architecture

```mermaid
flowchart TB
    A[User] --> B[Frontend Interface]
    B --> C[HTML CSS JavaScript]

    C --> D[Node.js Backend]
    D --> E[Express REST API]

    E --> F[Authentication and Authorization]
    E --> G[Inventory Management]
    E --> H[Product and Warehouse Management]
    E --> I[Supplier and Procurement Management]
    E --> J[Dataset Import]

    F --> K[Firebase Authentication]
    F --> L[PostgreSQL Sessions]

    G --> M[(PostgreSQL Database)]
    H --> M
    I --> M
    J --> M

    M --> N[Drizzle ORM]
    N --> O[Database Repository Layer]

    O --> P[Analytics and Intelligence Engine]

    P --> Q[Demand Forecasting]
    P --> R[K-Means RFM Segmentation]
    P --> S[Risk and Anomaly Analysis]
    P --> T[Festival Intelligence]

    P --> U[Gemini AI Copilot]
    U --> V[Google Gemini API]

    P --> W[Reports and Recommendations]
    W --> B
```

---

## 📂 Project Structure

```text
IntellStock/
│
├── dataset/
│   ├── dataset.csv
│   ├── intellstock-demo-data.json
│   └── README.md
│
├── lib/
│   ├── aiEngine.js
│   ├── contextBuilder.js
│   ├── csv.js
│   ├── datasetImport.js
│   ├── geminiCopilot.js
│   ├── logic.js
│   ├── productManagement.js
│   └── store.js
│
├── public/
│   └── assets/
│       └── aistudio/
│
├── src/
│   ├── db/
│   │   ├── drizzle.config.ts
│   │   ├── index.ts
│   │   ├── repository.ts
│   │   └── schema.ts
│   │
│   └── lib/
│       └── firebase-admin.ts
│
├── static/
│   ├── app.js
│   ├── index.html
│   └── styles.css
│
├── firebase-applet-config.json
├── metadata.json
├── .env.example
├── .gitignore
├── bun.lock
├── package-lock.json
├── package.json
├── server.js
└── README.md
```

---

## ⚙️ Installation and Setup

### 1. Clone the Repository

```bash
git clone https://github.com/Sridharan03/IntellStock.git
cd IntellStock
```

### 2. Install Node.js Dependencies

Install a supported Node.js version and npm.

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the project root using `.env.example` as a reference.

```env
PORT=3000

# PostgreSQL Database
SQL_HOST=your_postgresql_host_or_cloud_sql_socket
SQL_DB_NAME=your_database_name
SQL_USER=your_database_user
SQL_PASSWORD=your_database_password

# Database migration administrator credentials
SQL_ADMIN_USER=your_database_admin_user
SQL_ADMIN_PASSWORD=your_database_admin_password

# Gemini AI
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-helium

# Application Configuration
CORS_ALLOWED_ORIGINS=
RESET_DEMO_DATA=false
```

**Important:**
- Configure PostgreSQL before starting the application.
- For Google Cloud SQL deployments, use the appropriate Cloud SQL connection configuration and credentials.
- `SQL_ADMIN_USER` and `SQL_ADMIN_PASSWORD` are used by Drizzle Kit for database migrations.
- `GEMINI_API_KEY` is required for INTELL-BOT.
- Never commit your actual `.env` file or credentials to GitHub.

### 4. Initialize the Database Schema

The database schema is defined in:

```text
src/db/schema.ts
```

The project uses Drizzle ORM and Drizzle Kit.

Generate and apply database migrations using the configured database credentials:

```bash
npx drizzle-kit generate --config=src/db/drizzle.config.ts
npx drizzle-kit migrate --config=src/db/drizzle.config.ts
```

Apply the schema to a properly configured PostgreSQL database before starting the application. Do not run destructive database resets against an existing production database.

### 5. Start the Application

Development:

```bash
npm run dev
```

Production start command:

```bash
npm start
```

### 6. Open in Browser

```text
http://localhost:3000
```

The application uses the configured `PORT` environment variable, with port 3000 as the default.

---

## 🔐 Demo Login Credentials

The project includes demonstration accounts that are seeded into PostgreSQL when the application initializes an empty user setup.

| Role | Username | Password |
|---|---|---|
| Administrator | `admin` | `123` |
| Warehouse Manager | `alex` | `intellstock123` |
| Procurement Manager | `ravi` | `proc123` |
| Operator | `neha` | `ops123` |
| Viewer | `viewer` | `view123` |

**Security Note:** These credentials are for demonstration purposes only. Change or disable them before production deployment. Never use these passwords for real business accounts.

---

## 📊 Dataset Information

IntellStock includes a comprehensive inventory dataset in:

```text
dataset/dataset.csv
```

The dataset supports product, inventory, warehouse, supplier, demand forecast, festival, asset, and historical movement information.

### Required CSV Columns

- `sku`
- `product_name`
- `category`
- `selling_price`
- `current_stock`
- `warehouse_name`
- `supplier_name`

### Additional Optional Columns

- Product information: `product_id`, `brand`, `unit_cost`, `reorder_point`, `safety_stock`.
- Inventory information: `reserved_stock`, `damaged_stock`, `in_transit_stock`.
- Warehouse information: `warehouse_id`, `warehouse_location`, `total_capacity`, `zone_name`.
- Supplier information: `supplier_id`, `supplier_contact`, `reliability_score`, `quality_score`.
- Forecasting information: `predicted_demand`, `lower_bound`, `upper_bound`, `confidence_score`.
- Festival information: `festival_name`, `start_date`, `end_date`, `expected_demand_multiplier`.
- Historical movement information: `transaction_count`, `last_transaction_date`, `transaction_quantity`.
- Asset information: `asset_id`, `asset_name`, `asset_type`, `asset_status`.

The importer supports header normalization, validation, duplicate SKU detection, and database-backed dataset import history.

The bundled dataset can be used to explore the application's inventory and analytics functionality.

The repository also includes:

```text
dataset/intellstock-demo-data.json
```

This file contains demonstration data for the project.

---

## 🔒 Important Data and Deployment Notes

- PostgreSQL is the primary persistent database for warehouse and application records.
- Drizzle ORM provides the database schema and repository integration.
- Products, inventory balances, stock transactions, warehouses, suppliers, purchase orders, users, sessions, and audit information are represented in the PostgreSQL data model.
- Dataset import history and validation information are also represented in the database schema.
- The application loads database records into a workspace snapshot for analytics and business logic. The snapshot is not intended to replace PostgreSQL as the permanent source of truth.
- The bundled CSV dataset is automatically seeded when the database has no products, according to the current initialization logic.
- The application includes a database health endpoint at `/api/health`.
- The administrator database status endpoint is `/api/admin/db-status`.
- Configure secure PostgreSQL credentials and database backups for production.
- Configure `GEMINI_API_KEY` as a backend secret.
- Configure Firebase authentication for the intended deployment environment.
- Use HTTPS, secure credentials, appropriate CORS settings, and production-safe user accounts.
- Verify database connectivity and data persistence after deployment and application restarts.

---

## 🚀 Future Enhancements

- Advanced time-series forecasting with additional model evaluation.
- Real-time inventory synchronization.
- Automated low-stock and procurement notifications.
- Advanced supplier performance prediction.
- Multi-warehouse inventory optimization.
- Enhanced AI-powered procurement planning.
- More comprehensive anomaly detection using dedicated machine learning models.
- Automated database backup and recovery.
- Advanced reporting and business intelligence.
- Mobile-friendly warehouse operations.
- Automated integration and functional testing.

---

## 🏆 Project Achievement

**Second Prize – SNS College Hackathon, Coimbatore**

IntellStock was developed as an AI-powered smart warehouse management solution combining inventory management, PostgreSQL data storage, machine learning techniques, predictive analytics, and Gemini-powered decision support.

---

## 👨‍💻 Developed By

**Sridharan P.**

B.Tech Electronics and Communication Engineering  
AI & ML Enthusiast | Python Developer

GitHub: [@Sridharan03](https://github.com/Sridharan03)

Project Repository: [IntellStock](https://github.com/Sridharan03/IntellStock)

---

⭐ If you find this project interesting, consider giving the repository a star!

