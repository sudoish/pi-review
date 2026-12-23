# Proof review

Pull request reviews that run the code first: an agent proves the change works, says what it is, why it is needed and how risky it is to merge, and guides you to a decision. Nothing reaches GitHub until you decide.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```
