# A stand-in for a Fly.io Sprite, for local testing with CREW_MODE=docker.
# Same layout as a Sprite: user "sprite", home /home/sprite, with node, python3, git and curl
# (the full node image already ships them, so the build needs no package downloads).
# Build with --build-arg INSTALL_AGENTS=1 to add the Claude Code, Codex and Gemini CLIs.
FROM node:22-bookworm
ARG INSTALL_AGENTS=0
RUN useradd -m -s /bin/bash sprite \
 && if [ "$INSTALL_AGENTS" = "1" ]; then npm i -g @anthropic-ai/claude-code @openai/codex @google/gemini-cli; fi
USER sprite
WORKDIR /home/sprite
CMD ["sleep", "infinity"]
