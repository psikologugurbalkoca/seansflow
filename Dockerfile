# Placeholder Dockerfile - feature/tests-docker-ci PR'ında Next.js standalone multi-stage build ile güncellenecektir
FROM node:22-alpine
WORKDIR /app
COPY . .
EXPOSE 3000
CMD ["node", "-e", "console.log('SeansFlow skeleton container')"]
