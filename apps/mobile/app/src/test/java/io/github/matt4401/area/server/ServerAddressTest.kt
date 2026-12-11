package io.github.matt4401.area.server

import org.junit.Assert.assertEquals
import org.junit.Test

class ServerAddressTest {
    private fun parse(raw: String, allowHttp: Boolean = false) = parseServerAddress(raw, allowHttp)

    @Test fun `keeps an https origin`() =
        assertEquals(AddressParse.Valid("https://area.example.com"), parse("https://area.example.com"))

    @Test fun `trims spaces, lowercases the host and drops the trailing slash`() =
        assertEquals(AddressParse.Valid("https://area.example.com"), parse("  HTTPS://Area.Example.com/ "))

    @Test fun `keeps a port`() =
        assertEquals(AddressParse.Valid("https://area.example.com:8443"), parse("https://area.example.com:8443"))

    @Test fun `defaults a missing scheme to http when cleartext is allowed`() =
        assertEquals(AddressParse.Valid("http://localhost:8099"), parse("localhost:8099", allowHttp = true))

    @Test fun `defaults a missing scheme to https`() =
        assertEquals(AddressParse.Valid("https://area.example.com"), parse("area.example.com"))

    @Test fun `refuses http unless allowed`() {
        assertEquals(AddressParse.InsecureScheme, parse("http://area.local"))
        assertEquals(AddressParse.Valid("http://10.0.2.2:8080"), parse("http://10.0.2.2:8080", allowHttp = true))
    }

    @Test fun `refuses what is not a bare origin`() {
        listOf(
            "", "   ", "area example", "https://", "ftp://area.example.com",
            "https://area.example.com/api", "https://area.example.com?x=1",
            "https://area.example.com#top", "https://user:pw@area.example.com",
        ).forEach { assertEquals(it, AddressParse.Invalid, parse(it)) }
    }
}
