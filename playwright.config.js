const { defineConfig, devices } = require("@playwright/test");
module.exports = defineConfig({
    testDir: "./e2e", timeout: 45000, fullyParallel: false, workers: 1,
    use: { baseURL: "http://127.0.0.1:4173", trace: "retain-on-failure" },
    projects: [
        { name:"chromium-desktop", use:{...devices["Desktop Chrome"]} },
        { name:"chromium-mobile", use:{...devices["Pixel 7"]} },
        { name:"webkit-mobile", use:{...devices["iPhone 13"]} }
    ],
    webServer: { command:"node scripts/fixture-app.js", url:"http://127.0.0.1:4173/health", reuseExistingServer:false, timeout:30000 }
});
