// Prints the NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_<chainId> line for a Foundry deployment file.
// Usage: node scripts/deployment-env.mjs 84532   (reads contracts/deployments/84532.json)
import fs from "node:fs";
const chainId = process.argv[2] ?? "84532";
const file = `contracts/deployments/${chainId}.json`;
if (!fs.existsSync(file)) {
  console.error(`No deployment file at ${file}. Run the forge deploy script first.`);
  process.exit(1);
}
const json = JSON.stringify(JSON.parse(fs.readFileSync(file, "utf8")));
console.log(`NEXT_PUBLIC_AFTERBELL_DEPLOYMENT_${chainId}='${json}'`);
