import { testDatabaseUrl } from "./test-database";

process.env.DATABASE_URL = testDatabaseUrl();
process.env.EVAL_TOKEN_ENABLED = "true";
process.env.ENFORCE_OPEN_HOURS = "false";
process.env.SIM_SPEED = "1";
process.env.LOG_LEVEL = "error";
process.env.APP_URL = "http://localhost:3000";
