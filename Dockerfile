# Use Node.js 20 Alpine as the base image for a small footprint
FROM node:20-alpine

# Set the working directory inside the container
WORKDIR /app

# Copy package.json and package-lock.json first to leverage Docker cache
COPY package*.json ./

# Install production dependencies only
RUN npm install --omit=dev

# Copy the rest of the application code
COPY . .

# Expose the port the app runs on (standard Express port is often 3000)
# Note: Check server.js or .env for the actual PORT if it differs
EXPOSE 3000

# Set environment variables (can be overridden at runtime)
ENV NODE_ENV=production

# Command to run the application
CMD ["npm", "start"]
