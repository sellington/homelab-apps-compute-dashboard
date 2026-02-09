#!/bin/sh

# Setup SSH directory
mkdir -p /root/.ssh
chmod 700 /root/.ssh

# Copy ID if it exists in the volume
if [ -f /app/keys/id_rsa ]; then
    echo "Configuring SSH keys..."
    cp /app/keys/id_rsa /root/.ssh/id_rsa
    chmod 600 /root/.ssh/id_rsa
    # Disable host key checking for strict automation
    echo "Host *" > /root/.ssh/config
    echo "    StrictHostKeyChecking no" >> /root/.ssh/config
    echo "    UserKnownHostsFile /dev/null" >> /root/.ssh/config
    echo "SSH keys configured."
else
    echo "WARNING: No SSH key found at /app/keys/id_rsa"
fi

# Run the main command
exec "$@"
