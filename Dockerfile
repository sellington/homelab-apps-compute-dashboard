FROM node:18-alpine

# Install SSH client
RUN apk add --no-cache openssh-client

WORKDIR /app

COPY package.json ./
RUN npm install

COPY . .

# Ensure entrypoint is executable
RUN chmod +x entrypoint.sh

EXPOSE 3000

ENTRYPOINT ["./entrypoint.sh"]
CMD ["node", "server.js"]
