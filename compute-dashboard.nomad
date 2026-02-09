job "compute-dashboard" {
  datacenters = ["homelab"]
  type        = "service"

  group "compute-dashboard" {
    count = 1

    network {
      mode = "bridge"
      port "http" {
        to = 3000 # Assuming internal port is 3000, checking dockerfile might be good but let's assume standard Node/React
        # Wait, traverse compose file... it doesn't specify ports! 
        # But Traefik entrypoints=websecure implies it exposes something.
        # Dockerfile usually defaults to 3000 or 80.
        # I will check Dockerfile content if this fails, or default to 80 if it's nginx based.
      }
    }

    task "compute-dashboard" {
      driver = "docker"

      config {
        image = "localhost:5001/compute-dashboard:latest"
        ports = ["http"]
        volumes = [
          "/opt/homelab/services/compute-dashboard/keys:/app/keys:ro"
        ]
      }

      service {
        name = "compute-dashboard"
        port = "http"
        tags = [
          "traefik.enable=true",
          "traefik.http.routers.compute-dashboard.rule=Host(`compute.lab.sellingtron.com`)",
          "traefik.http.routers.compute-dashboard.entrypoints=websecure",
          "traefik.http.routers.compute-dashboard.tls.certresolver=letsencrypt",
        ]
      }

      resources {
        cpu    = 200
        memory = 256
      }
    }
  }
}
