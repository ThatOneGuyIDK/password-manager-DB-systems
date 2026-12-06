Dependencies:
install Java JDK 17
Google Cloud CLI
Cloud SQL Auth Proxy


First time setup:
1. Authenticate with Google Cloud. Run:

gcloud auth login
gcloud auth application-default login
gcloud config set project cs4750-password-manager

2. Configure environment variables: Use .env file

3. Build project. Run:
   ./gradlew build(mac)
   .\gradlew.bat build(windows)



To Connect DB:
Run in terminal 1 under root project to open connection to DB: 
cloud-sql-proxy cs4750-password-manager:us-east4:password-manager-db --port 3306

Run in second terminal to load environment variables:

set -a
source .env
set +a

for .env file (it has db credentials)

Test connection:
./gradlew testConnection


Database Information:
Database engine: MySQL 8.4
Database name: password_manager
Hosting: Google Cloud SQL
Local proxy address: 127.0.0.1:3306
Java database connection: api/DBConnection.java

## SecureVault backend

Run the Java HTTP backend with `.\gradlew.bat bootRun` (or `./gradlew bootRun`). It listens on `http://localhost:8080/api`; `GET /api/health` checks liveness. The Chrome extension uses `API_CONFIG.BASE_URL` in `utils/config.js`.

Required backend environment:
- TOKEN_SECRET: long random secret used to sign stateless session/reset/change tokens. No token tables are created.
- MySQL connection: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME; or DB_JDBC_URL.
- Google Cloud SQL alternative: CLOUD_SQL_INSTANCE (project:region:instance) plus DB credentials; the mysql-socket-factory-connector-j-8 dependency is included.

The backend uses only the original 10 database tables. jBCrypt, Spring Boot web support, and Cloud SQL connector are normal build dependencies. See .env.example.
