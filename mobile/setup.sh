#!/bin/bash

# TalkOnce Native App Setup Script
# Run this on your local machine with Xcode/Android Studio installed

set -e

echo "🚀 TalkOnce Native App Setup"
echo "=============================="

# Check if npm is installed
if ! command -v npm &> /dev/null; then
    echo "❌ npm is not installed. Please install Node.js first."
    exit 1
fi

# Check current directory
if [ ! -f "capacitor.config.ts" ]; then
    echo "❌ Please run this script from the project root directory."
    exit 1
fi

# Build web app
echo ""
echo "📦 Building web app..."
npm run build

# Add iOS platform (if on macOS)
if [[ "$OSTYPE" == "darwin"* ]]; then
    echo ""
    echo "🍎 Adding iOS platform..."
    npx cap add ios 2>/dev/null || echo "iOS platform already exists"
    
    # Update iOS project
    echo "📱 Syncing to iOS..."
    npx cap sync ios
    
    echo ""
    echo "✅ iOS setup complete!"
    echo "   Run 'npx cap open ios' to open in Xcode"
else
    echo ""
    echo "⚠️  iOS platform requires macOS with Xcode"
fi

# Add Android platform
echo ""
echo "🤖 Adding Android platform..."
npx cap add android 2>/dev/null || echo "Android platform already exists"

# Update Android project
echo "📱 Syncing to Android..."
npx cap sync android

echo ""
echo "✅ Android setup complete!"
echo "   Run 'npx cap open android' to open in Android Studio"

echo ""
echo "=============================="
echo "🎉 Setup complete!"
echo ""
echo "Next steps:"
echo "1. For iOS: npx cap open ios (requires macOS + Xcode)"
echo "2. For Android: npx cap open android (requires Android Studio)"
echo ""
echo "After making web changes:"
echo "  npm run build && npx cap sync"
