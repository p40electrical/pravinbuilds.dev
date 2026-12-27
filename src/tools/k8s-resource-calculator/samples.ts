export const SUPPORTED_KINDS = [
  "Pod",
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "ReplicaSet",
  "Job",
  "CronJob",
] as const;

export const SAMPLE_OPTIONS = {
  replicas: "",
  nodeCpu: "8",
  nodeMemory: "16Gi",
};

export const SAMPLE_MANIFEST = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-api
  namespace: shop
spec:
  replicas: 3
  template:
    spec:
      initContainers:
        - name: migrate
          image: registry.example.com/checkout-api:2026.12
          resources:
            requests:
              cpu: 250m
              memory: 256Mi
            limits:
              cpu: 500m
              memory: 512Mi
        - name: metrics-proxy
          image: registry.example.com/metrics-proxy:1.4
          restartPolicy: Always
          resources:
            requests:
              cpu: 100m
              memory: 64Mi
            limits:
              cpu: 200m
              memory: 128Mi
      containers:
        - name: api
          image: registry.example.com/checkout-api:2026.12
          resources:
            requests:
              cpu: 500m
              memory: 512Mi
            limits:
              cpu: "1"
              memory: 1Gi
        - name: worker
          image: registry.example.com/checkout-worker:2026.12
          resources:
            requests:
              cpu: 250m
              memory: 1Gi
            limits:
              memory: 2Gi
`;

export const SAMPLE_QUANTITIES = `cpu: 250m
cpu: 0.25
cpu: 1500m
memory: 512Mi
memory: 512M
memory: 2Gi
memory: 2G
`;
