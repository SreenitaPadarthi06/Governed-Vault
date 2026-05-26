FROM node:18-alpine

WORKDIR /app

# Install dependencies
COPY package.json package-lock.json* ./
RUN npm install

# Copy project files
COPY . .

# Compile smart contracts
RUN npx hardhat compile

# Entrypoint handles deployment
CMD ["sh", "./docker/entrypoint.sh"]
